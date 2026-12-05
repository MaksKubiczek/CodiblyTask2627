import type { HttpException } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service.js';
import { ChargersService } from './chargers.service.js';

const NOW = new Date('2026-12-04T09:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

const charger = (id: string, code: string, status = 'AVAILABLE') => ({
  id,
  code,
  name: `Charger ${code}`,
  address: 'Street 1',
  city: 'London',
  latitude: 51.5,
  longitude: -0.12,
  powerKw: 50,
  connectorType: 'CCS',
  status,
  createdAt: NOW,
  updatedAt: NOW,
});

function setup() {
  const prisma = {
    charger: {
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn().mockResolvedValue(charger('c1', 'LDN-01')),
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
  it('lists chargers by city and code without internal fields', async () => {
    const { service, prisma } = setup();
    prisma.charger.findMany.mockResolvedValue([charger('c1', 'LDN-01')]);
    const list = await service.list();
    expect(prisma.charger.findMany).toHaveBeenCalledWith({ orderBy: [{ city: 'asc' }, { code: 'asc' }] });
    expect(list[0]).not.toHaveProperty('createdAt');
    expect(list[0]).toMatchObject({ id: 'c1', code: 'LDN-01', status: 'AVAILABLE' });
  });

  it('answers 404 CHARGER_NOT_FOUND for an unknown charger', async () => {
    const { service, prisma } = setup();
    prisma.charger.findUnique.mockResolvedValue(null);
    expect(await errorOf(service.get('nope'))).toMatchObject({ status: 404, code: 'CHARGER_NOT_FOUND' });
  });

  describe('availability', () => {
    it('gives each charger a reason it cannot be booked, if any', async () => {
      const { service, prisma } = setup();
      prisma.charger.findMany.mockResolvedValue([
        charger('free', 'A'),
        charger('busy', 'B'),
        charger('broken', 'C', 'OUT_OF_SERVICE'),
        charger('both', 'D', 'OUT_OF_SERVICE'),
      ]);
      prisma.reservation.findMany.mockResolvedValue([{ chargerId: 'busy' }, { chargerId: 'both' }]);

      const result = await service.availability('2026-12-05T10:00:00+01:00', 3);

      expect(result.startsAt).toBe('2026-12-05T09:00:00.000Z');
      expect(result.endsAt).toBe('2026-12-05T12:00:00.000Z');
      expect(result.chargers.map((c) => [c.chargerId, c.available, c.reason])).toEqual([
        ['free', true, null],
        ['busy', false, 'RESERVED'],
        ['broken', false, 'OUT_OF_SERVICE'],
        // Out of service wins: a reservation does not make a broken charger usable.
        ['both', false, 'OUT_OF_SERVICE'],
      ]);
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

    it('lists active reservations overlapping the range, in order', async () => {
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

    it('answers 404 for an unknown charger', async () => {
      const { service, prisma } = setup();
      prisma.charger.findUnique.mockResolvedValue(null);
      expect(await errorOf(service.occupancy('nope'))).toMatchObject({ status: 404, code: 'CHARGER_NOT_FOUND' });
      expect(prisma.reservation.findMany).not.toHaveBeenCalled();
    });
  });
});
