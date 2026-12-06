import type { HttpException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service.js';
import { ChargersService } from './chargers.service.js';

const NOW = new Date('2026-12-04T09:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

const station = (code: string) => ({
  id: `station-${code}`,
  code,
  name: `Station ${code}`,
  address: 'Street 1',
  city: 'London',
  latitude: 51.5,
  longitude: -0.12,
  createdAt: NOW,
});

/** A charging point; `id` doubles as a readable label in the assertions. */
const point = (id: string, number: number, status = 'AVAILABLE', stationCode = 'LDN-01') => ({
  id,
  stationId: `station-${stationCode}`,
  number,
  code: `${stationCode}-${number}`,
  powerKw: 50,
  connectorType: 'CCS',
  status,
  createdAt: NOW,
});

function setup() {
  const prisma = {
    station: { findMany: vi.fn().mockResolvedValue([]) },
    charger: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue({ ...point('c1', 1), station: station('LDN-01') }),
    },
    reservation: { findMany: vi.fn().mockResolvedValue([]) },
  };
  const service = new ChargersService(prisma as unknown as PrismaService, { now: () => NOW });
  return { service, prisma };
}

async function errorOf(call: Promise<unknown>) {
  try {
    await call;
  } catch (error) {
    return { status: (error as HttpException).getStatus(), ...((error as HttpException).getResponse() as object) };
  }
  throw new Error('expected the call to fail');
}

describe('ChargersService', () => {
  describe('stations', () => {
    it('lists stations with their charging points in order, without internal fields', async () => {
      const { service, prisma } = setup();
      prisma.station.findMany.mockResolvedValue([
        { ...station('LDN-01'), chargers: [point('p1', 1), point('p2', 2, 'OUT_OF_SERVICE')] },
      ]);

      const [first] = await service.stations();

      expect(prisma.station.findMany).toHaveBeenCalledWith({
        orderBy: [{ city: 'asc' }, { code: 'asc' }],
        include: { chargers: { orderBy: { number: 'asc' } } },
      });
      expect(first).toEqual({
        id: 'station-LDN-01',
        code: 'LDN-01',
        name: 'Station LDN-01',
        address: 'Street 1',
        city: 'London',
        latitude: 51.5,
        longitude: -0.12,
        chargers: [
          { id: 'p1', code: 'LDN-01-1', number: 1, powerKw: 50, connectorType: 'CCS', status: 'AVAILABLE' },
          { id: 'p2', code: 'LDN-01-2', number: 2, powerKw: 50, connectorType: 'CCS', status: 'OUT_OF_SERVICE' },
        ],
      });
    });
  });

  it('lists every charging point with the data of its station', async () => {
    const { service, prisma } = setup();
    prisma.charger.findMany.mockResolvedValue([{ ...point('p3', 3), station: station('LDN-01') }]);

    const [first] = await service.list();

    expect(prisma.charger.findMany).toHaveBeenCalledWith({
      orderBy: [{ station: { city: 'asc' } }, { station: { code: 'asc' } }, { number: 'asc' }],
      include: { station: true },
    });
    expect(first).toMatchObject({
      id: 'p3',
      code: 'LDN-01-3',
      number: 3,
      stationId: 'station-LDN-01',
      stationCode: 'LDN-01',
      name: 'Station LDN-01',
      city: 'London',
    });
    expect(first).not.toHaveProperty('createdAt');
    expect(first).not.toHaveProperty('station');
  });

  it('answers 404 CHARGER_NOT_FOUND for an unknown charging point', async () => {
    const { service, prisma } = setup();
    prisma.charger.findUnique.mockResolvedValue(null);
    expect(await errorOf(service.get('nope'))).toMatchObject({ status: 404, code: 'CHARGER_NOT_FOUND' });
  });

  describe('availability', () => {
    it('gives each charging point a reason it cannot be booked, if any', async () => {
      const { service, prisma } = setup();
      prisma.charger.findMany.mockResolvedValue([
        point('free', 1),
        point('busy', 2),
        point('broken', 3, 'OUT_OF_SERVICE'),
        point('both', 4, 'OUT_OF_SERVICE'),
      ]);
      prisma.reservation.findMany.mockResolvedValue([{ chargerId: 'busy' }, { chargerId: 'both' }]);

      const result = await service.availability('2026-12-05T10:00:00+01:00', 3);

      expect(result.startsAt).toBe('2026-12-05T09:00:00.000Z');
      expect(result.endsAt).toBe('2026-12-05T12:00:00.000Z');
      expect(result.chargers.map((c) => [c.chargerId, c.number, c.available, c.reason])).toEqual([
        ['free', 1, true, null],
        ['busy', 2, false, 'RESERVED'],
        ['broken', 3, false, 'OUT_OF_SERVICE'],
        // Out of service wins: a reservation does not make a broken point usable.
        ['both', 4, false, 'OUT_OF_SERVICE'],
      ]);
      // The station is given, so the UI can suggest another point of the same station first.
      expect(result.chargers[0].stationId).toBe('station-LDN-01');
    });

    it('treats points of one station independently: a booking blocks only its own point', async () => {
      const { service, prisma } = setup();
      prisma.charger.findMany.mockResolvedValue([point('p1', 1), point('p2', 2), point('p3', 3)]);
      prisma.reservation.findMany.mockResolvedValue([{ chargerId: 'p2' }]);
      const result = await service.availability('2026-12-05T10:00:00Z', 1);
      expect(result.chargers.filter((c) => c.available).map((c) => c.chargerId)).toEqual(['p1', 'p3']);
    });

    it('counts only active reservations overlapping the slot (cancelled ones and touching ends do not block)', async () => {
      const { service, prisma } = setup();
      await service.availability('2026-12-05T10:00:00Z', 2);
      expect(prisma.reservation.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            status: 'ACTIVE',
            startsAt: { lt: new Date('2026-12-05T12:00:00Z') },
            endsAt: { gt: new Date('2026-12-05T10:00:00Z') },
          },
        }),
      );
    });
  });

  describe('occupancy', () => {
    it('defaults to the next 7 days from now', async () => {
      const { service } = setup();
      const result = await service.occupancy('c1');
      expect(result.from).toBe(NOW.toISOString());
      expect(result.to).toBe(new Date(NOW.getTime() + 7 * DAY).toISOString());
    });

    it('lists active reservations of that point overlapping the range, in order', async () => {
      const { service, prisma } = setup();
      prisma.reservation.findMany.mockResolvedValue([
        { startsAt: new Date('2026-12-05T10:00:00Z'), endsAt: new Date('2026-12-05T12:00:00Z') },
      ]);
      const result = await service.occupancy('c1', '2026-12-05T00:00:00Z', '2026-12-06T00:00:00Z');

      expect(prisma.reservation.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            chargerId: 'c1',
            status: 'ACTIVE',
            startsAt: { lt: new Date('2026-12-06T00:00:00Z') },
            endsAt: { gt: new Date('2026-12-05T00:00:00Z') },
          },
          orderBy: { startsAt: 'asc' },
        }),
      );
      expect(result.reserved).toEqual([{ startsAt: '2026-12-05T10:00:00.000Z', endsAt: '2026-12-05T12:00:00.000Z' }]);
    });

    it('accepts a range of exactly 31 days', async () => {
      const { service } = setup();
      await expect(service.occupancy('c1', '2026-12-01T00:00:00Z', '2027-01-01T00:00:00Z')).resolves.toBeDefined();
    });

    it.each([
      ['longer than 31 days', '2026-12-01T00:00:00Z', '2027-01-01T00:00:01Z'],
      ['ending before it starts', '2026-12-05T00:00:00Z', '2026-12-04T00:00:00Z'],
      ['empty', '2026-12-05T00:00:00Z', '2026-12-05T00:00:00Z'],
    ])('rejects a range %s with 400 INVALID_RANGE before querying', async (_, from, to) => {
      const { service, prisma } = setup();
      expect(await errorOf(service.occupancy('c1', from, to))).toMatchObject({ status: 400, code: 'INVALID_RANGE' });
      expect(prisma.charger.findUnique).not.toHaveBeenCalled();
    });

    it('rejects "to" alone when it is not after now', async () => {
      const { service } = setup();
      expect(await errorOf(service.occupancy('c1', undefined, '2026-12-04T08:00:00Z'))).toMatchObject({
        code: 'INVALID_RANGE',
      });
    });

    it('answers 404 for an unknown charging point', async () => {
      const { service, prisma } = setup();
      prisma.charger.findUnique.mockResolvedValue(null);
      expect(await errorOf(service.occupancy('nope'))).toMatchObject({ status: 404, code: 'CHARGER_NOT_FOUND' });
      expect(prisma.reservation.findMany).not.toHaveBeenCalled();
    });
  });
});
