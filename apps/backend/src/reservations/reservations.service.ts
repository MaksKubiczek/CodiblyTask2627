import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { apiError } from '../common/api-error.js';
import { CLOCK, type Clock } from '../common/clock.js';
import type { EnvironmentVariables } from '../config/env.validation.js';
import {
  PG_EXCLUSION_VIOLATION,
  PG_FOREIGN_KEY_VIOLATION,
  PG_UNIQUE_VIOLATION,
  postgresErrorCode,
} from '../common/postgres-errors.js';
import type { Charger, ChargerStatus, Prisma, Reservation, Station } from '../generated/prisma/client.js';
import type { NoticeKind, NoticeLanguage } from '../notifications/notification-content.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  checkCancellation,
  checkNewReservation,
  checkReschedule,
  reservationEnd,
  reservationState,
} from './domain/reservation-rules.js';
import type { CreateReservationDto } from './dto/create-reservation.dto.js';
import type { RescheduleReservationDto } from './dto/reschedule-reservation.dto.js';
import type { ReservationDto } from './reservations.types.js';

const HOUR_MS = 60 * 60 * 1000;
const withCharger = { charger: { include: { station: true } } } as const;
type ReservationRow = Reservation & { charger: Charger & { station: Station } };

export interface CreateResult {
  reservation: ReservationDto;
  /** True when an earlier request with the same idempotency key created the reservation. */
  replayed: boolean;
}

@Injectable()
export class ReservationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly config: ConfigService<EnvironmentVariables, true>,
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
        await lockBookableCharger(tx, dto.chargerId);
        // One booking of a client at a time (advisory lock on its id), so parallel requests cannot pass the limit together.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${ownerId}))`;
        const limit = this.config.get('MAX_ACTIVE_RESERVATIONS', { infer: true });
        const active = await tx.reservation.count({ where: { ownerId, status: 'ACTIVE', endsAt: { gt: now } } });
        if (active >= limit) {
          throw apiError(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'TOO_MANY_RESERVATIONS',
            `You can hold at most ${limit} active reservations. Cancel one or wait until one is over.`,
            { limit },
          );
        }
        return tx.reservation.create({
          data: {
            chargerId: dto.chargerId,
            ownerId,
            startsAt,
            endsAt,
            idempotencyKey,
            contactEmail: dto.contactEmail ?? null,
            contactPhone: dto.contactPhone ?? null,
            language: dto.language ?? 'en',
          },
          include: withCharger,
        });
      });
      this.notify('CREATED', reservation);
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

    // Conditional update: the row is changed only if it is still active and has not ended in the meantime,
    // so of two concurrent cancels exactly one does the work (and sends the notification).
    const { count } = await this.prisma.reservation.updateMany({
      where: { id, ownerId, status: 'ACTIVE', endsAt: { gt: now } },
      data: { status: 'CANCELLED', cancelledAt: now },
    });
    const current = await this.prisma.reservation.findUniqueOrThrow({ where: { id }, include: withCharger });
    if (count === 0) {
      // Another request changed it first: cancelled already (idempotent answer) or ended meanwhile.
      const lateViolation = checkCancellation(current, now);
      if (lateViolation) throw apiError(HttpStatus.CONFLICT, lateViolation.code, lateViolation.message);
      return this.toDto(current, now);
    }
    this.notify('CANCELLED', current);
    return this.toDto(current, now);
  }

  /**
   * Moves an upcoming reservation to another time and/or charger in one step:
   * either the new slot is booked or nothing changes (no "cancel, then book"
   * gap in which someone else could take the old slot). The exclusion
   * constraint checks the new slot against all other reservations; the
   * reservation does not conflict with its own old slot because it is the same row.
   */
  async reschedule(ownerId: string, id: string, dto: RescheduleReservationDto): Promise<ReservationDto> {
    const now = this.clock.now();
    const reservation = await this.prisma.reservation.findFirst({ where: { id, ownerId }, include: withCharger });
    if (!reservation) {
      throw apiError(HttpStatus.NOT_FOUND, 'RESERVATION_NOT_FOUND', 'Reservation not found.');
    }
    const notEditable = checkReschedule(reservation, now);
    if (notEditable) {
      throw apiError(HttpStatus.CONFLICT, notEditable.code, notEditable.message);
    }

    const chargerId = dto.chargerId ?? reservation.chargerId;
    const startsAt = new Date(dto.startsAt);
    const endsAt = reservationEnd(startsAt, dto.hours);
    const unchanged =
      chargerId === reservation.chargerId &&
      startsAt.getTime() === reservation.startsAt.getTime() &&
      endsAt.getTime() === reservation.endsAt.getTime();
    if (unchanged) return this.toDto(reservation, now);

    const violation = checkNewReservation(startsAt, dto.hours, now);
    if (violation) {
      throw apiError(HttpStatus.UNPROCESSABLE_ENTITY, violation.code, violation.message);
    }

    try {
      const updated = await this.prisma.$transaction(async (tx) => {
        await lockBookableCharger(tx, chargerId);
        // Conditional: only a still active, not yet started reservation is moved.
        const { count } = await tx.reservation.updateMany({
          where: { id, ownerId, status: 'ACTIVE', startsAt: { gt: now } },
          data: { chargerId, startsAt, endsAt },
        });
        if (count === 0) {
          throw apiError(
            HttpStatus.CONFLICT,
            'RESERVATION_NOT_EDITABLE',
            'Only upcoming reservations can be changed.',
          );
        }
        return tx.reservation.findUniqueOrThrow({ where: { id }, include: withCharger });
      });
      this.notify('RESCHEDULED', updated);
      return this.toDto(updated, now);
    } catch (error) {
      if (postgresErrorCode(error) === PG_EXCLUSION_VIOLATION) {
        throw await this.slotTakenError(chargerId, startsAt, endsAt, id);
      }
      throw error;
    }
  }

  /** Best effort, not awaited: a notification must never fail or slow down the booking. */
  private notify(kind: NoticeKind, reservation: ReservationRow): void {
    if (!reservation.contactEmail && !reservation.contactPhone) return;
    void this.notifications.notify({
      kind,
      // Rows only ever hold a language the API accepted (CHECK constraint).
      language: reservation.language as NoticeLanguage,
      reservation: {
        id: reservation.id,
        startsAt: reservation.startsAt,
        endsAt: reservation.endsAt,
        charger: {
          code: reservation.charger.code,
          stationName: reservation.charger.station.name,
          number: reservation.charger.number,
          address: reservation.charger.station.address,
          city: reservation.charger.station.city,
        },
      },
      contact: { email: reservation.contactEmail, phone: reservation.contactPhone },
    });
  }

  /** 409 with the conflicting slots, so the UI can tell the user what is taken. */
  private async slotTakenError(chargerId: string, startsAt: Date, endsAt: Date, excludeId?: string) {
    const conflicts = await this.prisma.reservation.findMany({
      where: {
        chargerId,
        status: 'ACTIVE',
        startsAt: { lt: endsAt },
        endsAt: { gt: startsAt },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      orderBy: { startsAt: 'asc' },
      select: { startsAt: true, endsAt: true },
    });
    return apiError(
      HttpStatus.CONFLICT,
      'SLOT_TAKEN',
      'This charging point is already reserved for part of the selected time. Choose another time or point.',
      { conflicts: conflicts.map((c) => ({ startsAt: c.startsAt.toISOString(), endsAt: c.endsAt.toISOString() })) },
    );
  }

  private toDto(reservation: ReservationRow, now: Date): ReservationDto {
    const { charger } = reservation;
    return {
      id: reservation.id,
      charger: {
        id: charger.id,
        code: charger.code,
        number: charger.number,
        stationCode: charger.station.code,
        name: charger.station.name,
        city: charger.station.city,
      },
      startsAt: reservation.startsAt.toISOString(),
      endsAt: reservation.endsAt.toISOString(),
      hours: (reservation.endsAt.getTime() - reservation.startsAt.getTime()) / HOUR_MS,
      status: reservation.status,
      state: reservationState(reservation, now),
      createdAt: reservation.createdAt.toISOString(),
      cancelledAt: reservation.cancelledAt?.toISOString() ?? null,
      contact: { email: reservation.contactEmail, phone: reservation.contactPhone },
    };
  }
}

/**
 * Locks the charger row (FOR SHARE) for the rest of the transaction and checks
 * that it can be booked. A concurrent "take out of service" update waits until
 * the booking is committed, so the check cannot become stale before the insert.
 */
async function lockBookableCharger(tx: Prisma.TransactionClient, chargerId: string): Promise<void> {
  const [charger] = await tx.$queryRaw<{ status: ChargerStatus }[]>`
    SELECT status FROM chargers WHERE id = ${chargerId}::uuid FOR SHARE`;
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
}
