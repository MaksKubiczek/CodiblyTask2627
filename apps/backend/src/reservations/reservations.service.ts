import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { apiError } from '../common/api-error.js';
import { CLOCK, type Clock } from '../common/clock.js';
import {
  PG_EXCLUSION_VIOLATION,
  PG_FOREIGN_KEY_VIOLATION,
  PG_UNIQUE_VIOLATION,
  postgresErrorCode,
} from '../common/postgres-errors.js';
import type { Charger, ChargerStatus, Reservation } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  checkCancellation,
  checkNewReservation,
  reservationEnd,
  reservationState,
} from './domain/reservation-rules.js';
import type { CreateReservationDto } from './dto/create-reservation.dto.js';
import type { ReservationDto } from './reservations.types.js';

const HOUR_MS = 60 * 60 * 1000;
const withCharger = { charger: true } as const;

export interface CreateResult {
  reservation: ReservationDto;
  /** True when an earlier request with the same idempotency key created the reservation. */
  replayed: boolean;
}

@Injectable()
export class ReservationsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Creates a reservation. Consistency does not depend on timing in this code:
   * - overlapping bookings of a charger are rejected by an exclusion constraint;
   * - the charger row is locked (FOR SHARE) while inserting, so it cannot be
   *   taken out of service halfway through;
   * - with an idempotency key, a repeated request (double click, retry after a
   *   timeout) returns the reservation created by the first one (`replayed`),
   *   guaranteed by a unique index on (owner, key).
   */
  async create(ownerId: string, dto: CreateReservationDto, idempotencyKey?: string): Promise<CreateResult> {
    const now = this.clock.now();
    const startsAt = new Date(dto.startsAt);
    const endsAt = reservationEnd(startsAt, dto.hours);

    // A replay is answered first: the original request was valid when it was made,
    // even if its start time has passed since.
    if (idempotencyKey) {
      const earlier = await this.findReplay(ownerId, idempotencyKey, dto.chargerId, startsAt, endsAt, now);
      if (earlier) return earlier;
    }

    const violation = checkNewReservation(startsAt, dto.hours, now);
    if (violation) {
      throw apiError(HttpStatus.UNPROCESSABLE_ENTITY, violation.code, violation.message);
    }

    try {
      const reservation = await this.prisma.$transaction(async (tx) => {
        const [charger] = await tx.$queryRaw<{ status: ChargerStatus }[]>`
          SELECT status FROM chargers WHERE id = ${dto.chargerId}::uuid FOR SHARE`;
        if (!charger) {
          throw apiError(HttpStatus.NOT_FOUND, 'CHARGER_NOT_FOUND', 'The selected charger does not exist.');
        }
        if (charger.status !== 'AVAILABLE') {
          throw apiError(
            HttpStatus.CONFLICT,
            'CHARGER_UNAVAILABLE',
            'The selected charger is out of service and cannot be booked. Choose another charger.',
          );
        }
        return tx.reservation.create({
          data: { chargerId: dto.chargerId, ownerId, startsAt, endsAt, idempotencyKey },
          include: withCharger,
        });
      });
      return { reservation: this.toDto(reservation, now), replayed: false };
    } catch (error) {
      const code = postgresErrorCode(error);
      // A concurrent request with the same key won the race: return its result.
      if (idempotencyKey && (code === PG_UNIQUE_VIOLATION || code === PG_EXCLUSION_VIOLATION)) {
        const earlier = await this.findReplay(ownerId, idempotencyKey, dto.chargerId, startsAt, endsAt, now);
        if (earlier) return earlier;
      }
      if (code === PG_EXCLUSION_VIOLATION) {
        throw await this.slotTakenError(dto.chargerId, startsAt, endsAt);
      }
      if (code === PG_FOREIGN_KEY_VIOLATION) {
        throw apiError(HttpStatus.NOT_FOUND, 'CHARGER_NOT_FOUND', 'The selected charger does not exist.');
      }
      throw error;
    }
  }

  /**
   * The reservation an earlier request with this key created, or null. A key
   * reused for a different booking is a client bug and answers 422.
   */
  private async findReplay(
    ownerId: string,
    idempotencyKey: string,
    chargerId: string,
    startsAt: Date,
    endsAt: Date,
    now: Date,
  ): Promise<CreateResult | null> {
    const earlier = await this.prisma.reservation.findUnique({
      where: { ownerId_idempotencyKey: { ownerId, idempotencyKey } },
      include: withCharger,
    });
    if (!earlier) return null;
    const samePayload =
      earlier.chargerId === chargerId &&
      earlier.startsAt.getTime() === startsAt.getTime() &&
      earlier.endsAt.getTime() === endsAt.getTime();
    if (!samePayload) {
      throw apiError(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'IDEMPOTENCY_KEY_REUSED',
        'This Idempotency-Key was already used for a different reservation. Send a new key for a new booking.',
      );
    }
    return { reservation: this.toDto(earlier, now), replayed: true };
  }

  /** All reservations of the client (active and cancelled), soonest first. */
  async listForOwner(ownerId: string): Promise<ReservationDto[]> {
    const now = this.clock.now();
    const reservations = await this.prisma.reservation.findMany({
      where: { ownerId },
      orderBy: { startsAt: 'asc' },
      include: withCharger,
    });
    return reservations.map((r) => this.toDto(r, now));
  }

  /** Cancels the client's reservation. Idempotent: cancelling twice returns the cancelled reservation. */
  async cancel(ownerId: string, id: string): Promise<ReservationDto> {
    const now = this.clock.now();
    // Someone else's reservation answers 404 too, so ids of other clients cannot be probed.
    const reservation = await this.prisma.reservation.findFirst({ where: { id, ownerId }, include: withCharger });
    if (!reservation) {
      throw apiError(HttpStatus.NOT_FOUND, 'RESERVATION_NOT_FOUND', 'Reservation not found.');
    }
    const violation = checkCancellation(reservation, now);
    if (violation) {
      throw apiError(HttpStatus.CONFLICT, violation.code, violation.message);
    }
    if (reservation.status === 'CANCELLED') {
      return this.toDto(reservation, now);
    }

    // Conditional update guards against a concurrent cancel of the same reservation.
    await this.prisma.reservation.updateMany({
      where: { id, ownerId, status: 'ACTIVE' },
      data: { status: 'CANCELLED', cancelledAt: now },
    });
    const cancelled = await this.prisma.reservation.findUniqueOrThrow({ where: { id }, include: withCharger });
    return this.toDto(cancelled, now);
  }

  /** 409 with the conflicting slots, so the UI can tell the user what is taken. */
  private async slotTakenError(chargerId: string, startsAt: Date, endsAt: Date) {
    const conflicts = await this.prisma.reservation.findMany({
      where: { chargerId, status: 'ACTIVE', startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
      orderBy: { startsAt: 'asc' },
      select: { startsAt: true, endsAt: true },
    });
    return apiError(
      HttpStatus.CONFLICT,
      'SLOT_TAKEN',
      'This charger is already reserved for part of the selected time. Choose another time or charger.',
      { conflicts: conflicts.map((c) => ({ startsAt: c.startsAt.toISOString(), endsAt: c.endsAt.toISOString() })) },
    );
  }

  private toDto(reservation: Reservation & { charger: Charger }, now: Date): ReservationDto {
    const { charger } = reservation;
    return {
      id: reservation.id,
      charger: { id: charger.id, code: charger.code, name: charger.name, city: charger.city },
      startsAt: reservation.startsAt.toISOString(),
      endsAt: reservation.endsAt.toISOString(),
      hours: (reservation.endsAt.getTime() - reservation.startsAt.getTime()) / HOUR_MS,
      status: reservation.status,
      state: reservationState(reservation, now),
      createdAt: reservation.createdAt.toISOString(),
      cancelledAt: reservation.cancelledAt?.toISOString() ?? null,
    };
  }
}
