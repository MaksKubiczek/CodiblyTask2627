import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { apiError } from '../common/api-error.js';
import { CLOCK, type Clock } from '../common/clock.js';
import type { Charger } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AvailabilityResponse, ChargerDto, OccupancyResponse } from './chargers.types.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_OCCUPANCY_DAYS = 7;
const MAX_OCCUPANCY_DAYS = 31;

@Injectable()
export class ChargersService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(): Promise<ChargerDto[]> {
    const chargers = await this.prisma.charger.findMany({ orderBy: [{ city: 'asc' }, { code: 'asc' }] });
    return chargers.map(toChargerDto);
  }

  async get(id: string): Promise<ChargerDto> {
    return toChargerDto(await this.findOrThrow(id));
  }

  async findOrThrow(id: string): Promise<Charger> {
    const charger = await this.prisma.charger.findUnique({ where: { id } });
    if (!charger) {
      throw apiError(HttpStatus.NOT_FOUND, 'CHARGER_NOT_FOUND', 'The selected charger does not exist.');
    }
    return charger;
  }

  /**
   * Which chargers can be booked for [startsAt, startsAt + hours). Used to
   * suggest another charger when the chosen one is taken. Informational only:
   * the booking itself is still checked by the database.
   */
  async availability(startsAtIso: string, hours: number): Promise<AvailabilityResponse> {
    const startsAt = new Date(startsAtIso);
    const endsAt = new Date(startsAt.getTime() + hours * 60 * 60 * 1000);
    const [chargers, busy] = await Promise.all([
      this.prisma.charger.findMany({ orderBy: [{ city: 'asc' }, { code: 'asc' }] }),
      this.prisma.reservation.findMany({
        where: { status: 'ACTIVE', startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
        distinct: ['chargerId'],
        select: { chargerId: true },
      }),
    ]);
    const reserved = new Set(busy.map((r) => r.chargerId));
    return {
      startsAt: startsAt.toISOString(),
      endsAt: endsAt.toISOString(),
      chargers: chargers.map((charger) => {
        const reason =
          charger.status !== 'AVAILABLE' ? 'OUT_OF_SERVICE' : reserved.has(charger.id) ? 'RESERVED' : null;
        return { chargerId: charger.id, code: charger.code, available: reason === null, reason };
      }),
    };
  }

  /** Reserved time slots of a charger, for the calendar and for picking a free slot. */
  async occupancy(id: string, fromIso?: string, toIso?: string): Promise<OccupancyResponse> {
    const from = fromIso ? new Date(fromIso) : this.clock.now();
    const to = toIso ? new Date(toIso) : new Date(from.getTime() + DEFAULT_OCCUPANCY_DAYS * DAY_MS);
    if (to <= from || to.getTime() - from.getTime() > MAX_OCCUPANCY_DAYS * DAY_MS) {
      throw apiError(
        HttpStatus.BAD_REQUEST,
        'INVALID_RANGE',
        `"to" must be after "from" and at most ${MAX_OCCUPANCY_DAYS} days later.`,
      );
    }

    await this.findOrThrow(id);
    const reservations = await this.prisma.reservation.findMany({
      where: { chargerId: id, status: 'ACTIVE', startsAt: { lt: to }, endsAt: { gt: from } },
      orderBy: { startsAt: 'asc' },
      select: { startsAt: true, endsAt: true },
    });

    return {
      chargerId: id,
      from: from.toISOString(),
      to: to.toISOString(),
      reserved: reservations.map((r) => ({ startsAt: r.startsAt.toISOString(), endsAt: r.endsAt.toISOString() })),
    };
  }
}

export function toChargerDto(charger: Charger): ChargerDto {
  return {
    id: charger.id,
    code: charger.code,
    name: charger.name,
    address: charger.address,
    city: charger.city,
    latitude: charger.latitude,
    longitude: charger.longitude,
    powerKw: charger.powerKw,
    connectorType: charger.connectorType,
    status: charger.status,
  };
}
