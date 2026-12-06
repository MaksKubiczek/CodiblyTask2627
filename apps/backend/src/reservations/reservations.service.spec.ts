import type { HttpException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation.js';
import type { NotificationsService } from '../notifications/notifications.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { ReservationsService } from './reservations.service.js';

/**
 * Unit tests of the reservation workflow with an in-memory fake of Prisma.
 * The end-to-end tests prove the happy paths against PostgreSQL; these cover
 * every branch, incl. the database errors that are hard to provoke on purpose
 * (a lost race, an unexpected error, a row changed between read and write).
 */

const NOW = new Date('2026-12-04T09:00:00Z');
const OWNER = '6f1c2b0e-4a8d-4e3b-9a51-0c2d7e9f1a23';
const OTHER_CHARGER = '0d1e2f3a-4b5c-4d6e-8f70-8192a3b4c5d6';
const KEY = 'key-1234-abcd';

const station = {
  id: '9a8b7c6d-1111-4222-8333-444455556666',
  code: 'LDN-01',
  name: "King's Cross",
  address: 'York Way',
  city: 'London',
  latitude: 51.5,
  longitude: -0.12,
  createdAt: NOW,
};

/** Charging point 2 of the station: the unit a reservation books. */
const charger = {
  id: '44d69b5e-7f09-4d40-865f-8722aafb0fdf',
  stationId: station.id,
  number: 2,
  code: 'LDN-01-2',
  powerKw: 150,
  connectorType: 'CCS',
  status: 'AVAILABLE',
  createdAt: NOW,
  station,
};

type Row = ReturnType<typeof row>;
function row(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'b1d2c3e4-0000-4000-8000-000000000001',
    chargerId: charger.id,
    ownerId: OWNER,
    startsAt: new Date('2026-12-05T10:00:00Z'),
    endsAt: new Date('2026-12-05T12:00:00Z'),
    status: 'ACTIVE' as 'ACTIVE' | 'CANCELLED',
    createdAt: NOW,
    cancelledAt: null as Date | null,
    idempotencyKey: null as string | null,
    contactEmail: null as string | null,
    contactPhone: null as string | null,
    language: 'en',
    charger,
    ...overrides,
  };
}

/** A Prisma error as the pg driver adapter reports a PostgreSQL constraint violation. */
const pgError = (sqlState: string) =>
  Object.assign(new Error(`db error ${sqlState}`), {
    code: 'P2010',
    meta: { driverAdapterError: { cause: { originalCode: sqlState } } },
  });
const prismaUniqueError = () => Object.assign(new Error('unique'), { code: 'P2002' });

function setup({ chargerStatus = 'AVAILABLE' as string | null, maxActive = 5 } = {}) {
  const reservation = {
    findUnique: vi.fn<(args: unknown) => Promise<Row | null>>().mockResolvedValue(null),
    findFirst: vi.fn<(args: unknown) => Promise<Row | null>>().mockResolvedValue(null),
    findMany: vi.fn<(args: unknown) => Promise<unknown[]>>().mockResolvedValue([]),
    findUniqueOrThrow: vi.fn<(args: unknown) => Promise<Row>>(),
    create: vi.fn<(args: { data: Record<string, unknown> }) => Promise<Row>>(async ({ data }) => row(data)),
    updateMany: vi.fn<(args: unknown) => Promise<{ count: number }>>().mockResolvedValue({ count: 1 }),
    count: vi.fn<(args: unknown) => Promise<number>>().mockResolvedValue(0),
  };
  const queryRaw = vi.fn().mockResolvedValue(chargerStatus === null ? [] : [{ status: chargerStatus }]);
  const executeRaw = vi.fn().mockResolvedValue(1);
  const tx = { reservation, $queryRaw: queryRaw, $executeRaw: executeRaw };
  const prisma = {
    reservation,
    $transaction: vi.fn(async (work: (client: typeof tx) => Promise<unknown>) => work(tx)),
  };
  const notifications = { notify: vi.fn().mockResolvedValue(undefined) };
  const service = new ReservationsService(
    prisma as unknown as PrismaService,
    notifications as unknown as NotificationsService,
    { now: () => NOW },
    { get: () => maxActive } as unknown as ConfigService<EnvironmentVariables, true>,
  );
  return { service, prisma, reservation, queryRaw, executeRaw, notifications };
}

const valid = { chargerId: charger.id, startsAt: '2026-12-05T10:00:00Z', hours: 2 };

/** Runs the call and returns the API error body it threw. */
async function errorOf(call: Promise<unknown>) {
  try {
    await call;
  } catch (error) {
    return { status: (error as HttpException).getStatus?.(), ...((error as HttpException).getResponse?.() as object) } as {
      status: number;
      code: string;
      details?: unknown;
    };
  }
  throw new Error('expected the call to fail');
}

describe('ReservationsService', () => {
  describe('create', () => {
    it('refuses a booking over the limit of active reservations of the client, before inserting', async () => {
      const { service, reservation, executeRaw } = setup({ maxActive: 5 });
      reservation.count.mockResolvedValue(5);
      const error = await errorOf(service.create(OWNER, valid));
      expect(error).toMatchObject({ statusCode: 422, code: 'TOO_MANY_RESERVATIONS', details: { limit: 5 } });
      expect(String((executeRaw.mock.calls[0][0] as TemplateStringsArray).join('?'))).toContain('pg_advisory_xact_lock');
      expect(reservation.count).toHaveBeenCalledWith({ where: { ownerId: OWNER, status: 'ACTIVE', endsAt: { gt: NOW } } });
      expect(reservation.create).not.toHaveBeenCalled();
    });

    it('books while the client is under the limit', async () => {
      const { service, reservation } = setup({ maxActive: 5 });
      reservation.count.mockResolvedValue(4);
      await service.create(OWNER, valid);
      expect(reservation.create).toHaveBeenCalledTimes(1);
    });

    it('inserts the reservation under a lock of the charger and derives the end from the hours', async () => {
      const { service, reservation, queryRaw } = setup();
      const result = await service.create(OWNER, { ...valid, contactEmail: 'a@b.io' }, KEY);

      expect(queryRaw).toHaveBeenCalledTimes(1);
      expect(String((queryRaw.mock.calls[0][0] as TemplateStringsArray).join('?'))).toContain('FOR SHARE');
      expect(reservation.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            ownerId: OWNER,
            startsAt: new Date('2026-12-05T10:00:00Z'),
            endsAt: new Date('2026-12-05T12:00:00Z'),
            idempotencyKey: KEY,
            contactEmail: 'a@b.io',
            contactPhone: null,
            language: 'en',
          }),
        }),
      );
      expect(result).toMatchObject({ replayed: false, reservation: { hours: 2, state: 'UPCOMING', status: 'ACTIVE' } });
    });

    it.each([
      ['in the past', { startsAt: '2026-12-04T08:00:00Z' }, 'START_IN_PAST'],
      ['not on a half hour', { startsAt: '2026-12-05T10:15:00Z' }, 'START_NOT_ALIGNED'],
      ['too far ahead', { startsAt: '2027-01-10T10:00:00Z' }, 'TOO_FAR_AHEAD'],
    ])('rejects a start %s with 422 without touching the database', async (_, change, code) => {
      const { service, prisma } = setup();
      expect(await errorOf(service.create(OWNER, { ...valid, ...change }))).toMatchObject({ status: 422, code });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it.each([
      ['out of service', 'OUT_OF_SERVICE', 409, 'CHARGER_UNAVAILABLE'],
      ['missing', null, 404, 'CHARGER_NOT_FOUND'],
    ])('refuses a charger that is %s, checked under the lock', async (_, chargerStatus, status, code) => {
      const { service, reservation } = setup({ chargerStatus });
      expect(await errorOf(service.create(OWNER, valid))).toMatchObject({ status, code });
      expect(reservation.create).not.toHaveBeenCalled();
    });

    it('turns an overlap reported by the database into 409 SLOT_TAKEN with the conflicting slots', async () => {
      const { service, reservation } = setup();
      reservation.create.mockRejectedValue(pgError('23P01'));
      reservation.findMany.mockResolvedValue([
        { startsAt: new Date('2026-12-05T09:00:00Z'), endsAt: new Date('2026-12-05T11:00:00Z') },
      ]);

      const error = await errorOf(service.create(OWNER, valid));

      expect(error).toMatchObject({
        status: 409,
        code: 'SLOT_TAKEN',
        details: { conflicts: [{ startsAt: '2026-12-05T09:00:00.000Z', endsAt: '2026-12-05T11:00:00.000Z' }] },
      });
      // Only active reservations of that charger overlapping the requested time are listed.
      expect(reservation.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            chargerId: charger.id,
            status: 'ACTIVE',
            startsAt: { lt: new Date('2026-12-05T12:00:00Z') },
            endsAt: { gt: new Date('2026-12-05T10:00:00Z') },
          }),
        }),
      );
    });

    it('answers 404 when the charger disappears between the lock and the insert (foreign key)', async () => {
      const { service, reservation } = setup();
      reservation.create.mockRejectedValue(pgError('23503'));
      expect(await errorOf(service.create(OWNER, valid))).toMatchObject({ status: 404, code: 'CHARGER_NOT_FOUND' });
    });

    it('does not hide unexpected database errors', async () => {
      const { service, reservation } = setup();
      const failure = new Error('connection reset');
      reservation.create.mockRejectedValue(failure);
      await expect(service.create(OWNER, valid)).rejects.toBe(failure);
    });

    it('sends no notification when the booking failed', async () => {
      const { service, reservation, notifications } = setup();
      reservation.create.mockRejectedValue(pgError('23P01'));
      await errorOf(service.create(OWNER, { ...valid, contactEmail: 'a@b.io' }));
      expect(notifications.notify).not.toHaveBeenCalled();
    });

    describe('idempotency', () => {
      it('returns the earlier reservation for a repeated key without inserting again', async () => {
        const { service, reservation, prisma } = setup();
        reservation.findUnique.mockResolvedValue(row({ idempotencyKey: KEY }));

        const result = await service.create(OWNER, valid, KEY);

        expect(result).toMatchObject({ replayed: true, reservation: { id: row().id } });
        expect(prisma.$transaction).not.toHaveBeenCalled();
        expect(reservation.findUnique).toHaveBeenCalledWith(
          expect.objectContaining({ where: { ownerId_idempotencyKey: { ownerId: OWNER, idempotencyKey: KEY } } }),
        );
      });

      it('replays even when the original start has passed in the meantime (a late retry)', async () => {
        const { service, reservation } = setup();
        const past = { startsAt: new Date('2026-12-04T08:00:00Z'), endsAt: new Date('2026-12-04T10:00:00Z') };
        reservation.findUnique.mockResolvedValue(row(past));
        const result = await service.create(OWNER, { ...valid, startsAt: '2026-12-04T08:00:00Z' }, KEY);
        expect(result.replayed).toBe(true);
      });

      it.each([
        ['another charger', { chargerId: OTHER_CHARGER }],
        ['another start', { startsAt: '2026-12-05T11:00:00Z' }],
        ['another duration', { hours: 3 }],
      ])('rejects a key reused for %s with 422', async (_, change) => {
        const { service, reservation, prisma } = setup();
        reservation.findUnique.mockResolvedValue(row({ idempotencyKey: KEY }));
        expect(await errorOf(service.create(OWNER, { ...valid, ...change }, KEY))).toMatchObject({
          status: 422,
          code: 'IDEMPOTENCY_KEY_REUSED',
        });
        expect(prisma.$transaction).not.toHaveBeenCalled();
      });

      it.each([
        ['the unique index (P2002)', prismaUniqueError],
        ['the exclusion constraint', () => pgError('23P01')],
      ])('returns the winner of a concurrent duplicate request that hit %s', async (_, failure) => {
        const { service, reservation } = setup();
        // The first lookup finds nothing (both requests start together), the insert loses the race,
        // the second lookup finds the winner's reservation.
        reservation.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(row({ idempotencyKey: KEY }));
        reservation.create.mockRejectedValue(failure());

        const result = await service.create(OWNER, valid, KEY);
        expect(result).toMatchObject({ replayed: true, reservation: { id: row().id } });
      });

      it('reports a real conflict when the overlap is someone else’s booking, not a duplicate', async () => {
        const { service, reservation } = setup();
        reservation.findUnique.mockResolvedValue(null);
        reservation.create.mockRejectedValue(pgError('23P01'));
        expect(await errorOf(service.create(OWNER, valid, KEY))).toMatchObject({ code: 'SLOT_TAKEN' });
      });

      it('rethrows a unique violation that is not about the idempotency key', async () => {
        const { service, reservation } = setup();
        const failure = prismaUniqueError();
        reservation.create.mockRejectedValue(failure);
        await expect(service.create(OWNER, valid)).rejects.toBe(failure);
      });
    });
  });

  describe('listForOwner', () => {
    it('lists only the caller’s reservations, soonest first, with the derived state', async () => {
      const { service, reservation } = setup();
      reservation.findMany.mockResolvedValue([
        row({ id: 'past', startsAt: new Date('2026-12-01T10:00:00Z'), endsAt: new Date('2026-12-01T11:00:00Z') }),
        row({ id: 'now', startsAt: new Date('2026-12-04T08:00:00Z'), endsAt: new Date('2026-12-04T10:00:00Z') }),
        row({ id: 'gone', status: 'CANCELLED', cancelledAt: NOW }),
      ]);

      const list = await service.listForOwner(OWNER);

      expect(reservation.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { ownerId: OWNER }, orderBy: { startsAt: 'asc' } }),
      );
      expect(list.map((r) => [r.id, r.state])).toEqual([
        ['past', 'COMPLETED'],
        ['now', 'ONGOING'],
        ['gone', 'CANCELLED'],
      ]);
      expect(list[2].cancelledAt).toBe(NOW.toISOString());
    });

    it('names the booked charging point and its station', async () => {
      const { service, reservation } = setup();
      reservation.findMany.mockResolvedValue([row()]);
      const [first] = await service.listForOwner(OWNER);
      expect(first.charger).toEqual({
        id: charger.id,
        code: 'LDN-01-2',
        number: 2,
        stationCode: 'LDN-01',
        name: "King's Cross",
        city: 'London',
      });
      expect(reservation.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ include: { charger: { include: { station: true } } } }),
      );
    });
  });

  describe('cancel', () => {
    it('cancels with a conditional update and notifies once', async () => {
      const { service, reservation, notifications } = setup();
      reservation.findFirst.mockResolvedValue(row({ contactEmail: 'a@b.io', language: 'pl' }));
      reservation.findUniqueOrThrow.mockResolvedValue(row({ status: 'CANCELLED', cancelledAt: NOW, contactEmail: 'a@b.io', language: 'pl' }));

      const result = await service.cancel(OWNER, row().id);

      expect(reservation.updateMany).toHaveBeenCalledWith({
        where: { id: row().id, ownerId: OWNER, status: 'ACTIVE', endsAt: { gt: NOW } },
        data: { status: 'CANCELLED', cancelledAt: NOW },
      });
      expect(result).toMatchObject({ status: 'CANCELLED', state: 'CANCELLED' });
      expect(notifications.notify).toHaveBeenCalledTimes(1);
      // In the language the reservation was booked in, whatever the app shows now.
      expect(notifications.notify).toHaveBeenCalledWith(expect.objectContaining({ kind: 'CANCELLED', language: 'pl' }));
    });

    it('answers 404 for an unknown reservation or one of another client', async () => {
      const { service, reservation } = setup();
      expect(await errorOf(service.cancel(OWNER, row().id))).toMatchObject({ status: 404, code: 'RESERVATION_NOT_FOUND' });
      expect(reservation.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: row().id, ownerId: OWNER } }));
    });

    it('is idempotent: a cancelled reservation is returned without another write or notification', async () => {
      const { service, reservation, notifications } = setup();
      reservation.findFirst.mockResolvedValue(row({ status: 'CANCELLED', cancelledAt: NOW, contactEmail: 'a@b.io' }));
      const result = await service.cancel(OWNER, row().id);
      expect(result.status).toBe('CANCELLED');
      expect(reservation.updateMany).not.toHaveBeenCalled();
      expect(notifications.notify).not.toHaveBeenCalled();
    });

    it('refuses to cancel a finished reservation', async () => {
      const { service, reservation } = setup();
      reservation.findFirst.mockResolvedValue(
        row({ startsAt: new Date('2026-12-04T06:00:00Z'), endsAt: new Date('2026-12-04T08:00:00Z') }),
      );
      expect(await errorOf(service.cancel(OWNER, row().id))).toMatchObject({ status: 409, code: 'RESERVATION_ENDED' });
      expect(reservation.updateMany).not.toHaveBeenCalled();
    });

    it('lets the loser of two concurrent cancels answer the same result without notifying again', async () => {
      const { service, reservation, notifications } = setup();
      reservation.findFirst.mockResolvedValue(row({ contactEmail: 'a@b.io' }));
      reservation.updateMany.mockResolvedValue({ count: 0 });
      reservation.findUniqueOrThrow.mockResolvedValue(row({ status: 'CANCELLED', cancelledAt: NOW, contactEmail: 'a@b.io' }));

      const result = await service.cancel(OWNER, row().id);

      expect(result.status).toBe('CANCELLED');
      expect(notifications.notify).not.toHaveBeenCalled();
    });

    it('refuses when the reservation ended between reading and writing', async () => {
      const { service, reservation } = setup();
      reservation.findFirst.mockResolvedValue(row());
      reservation.updateMany.mockResolvedValue({ count: 0 });
      reservation.findUniqueOrThrow.mockResolvedValue(
        row({ startsAt: new Date('2026-12-04T06:00:00Z'), endsAt: new Date('2026-12-04T09:00:00Z') }),
      );
      expect(await errorOf(service.cancel(OWNER, row().id))).toMatchObject({ status: 409, code: 'RESERVATION_ENDED' });
    });
  });

  describe('reschedule', () => {
    const move = { startsAt: '2026-12-05T11:00:00Z', hours: 3 };

    it('moves the reservation atomically: lock, conditional update, re-read', async () => {
      const { service, reservation, queryRaw, notifications } = setup();
      reservation.findFirst.mockResolvedValue(row({ contactPhone: '+48600700800' }));
      reservation.findUniqueOrThrow.mockResolvedValue(
        row({ startsAt: new Date('2026-12-05T11:00:00Z'), endsAt: new Date('2026-12-05T14:00:00Z'), contactPhone: '+48600700800' }),
      );

      const result = await service.reschedule(OWNER, row().id, move);

      expect(queryRaw).toHaveBeenCalledTimes(1);
      expect(reservation.updateMany).toHaveBeenCalledWith({
        where: { id: row().id, ownerId: OWNER, status: 'ACTIVE', startsAt: { gt: NOW } },
        data: { chargerId: charger.id, startsAt: new Date('2026-12-05T11:00:00Z'), endsAt: new Date('2026-12-05T14:00:00Z') },
      });
      expect(result).toMatchObject({ startsAt: '2026-12-05T11:00:00.000Z', hours: 3 });
      expect(notifications.notify).toHaveBeenCalledWith(expect.objectContaining({ kind: 'RESCHEDULED' }));
    });

    it('does not write anything when nothing changes', async () => {
      const { service, reservation, prisma, notifications } = setup();
      reservation.findFirst.mockResolvedValue(row({ contactEmail: 'a@b.io' }));
      const result = await service.reschedule(OWNER, row().id, { startsAt: '2026-12-05T10:00:00Z', hours: 2 });
      expect(result.id).toBe(row().id);
      expect(prisma.$transaction).not.toHaveBeenCalled();
      expect(notifications.notify).not.toHaveBeenCalled();
    });

    it('moves to another charger, checking that one under the lock', async () => {
      const { service, reservation, queryRaw } = setup({ chargerStatus: 'OUT_OF_SERVICE' });
      reservation.findFirst.mockResolvedValue(row());
      expect(await errorOf(service.reschedule(OWNER, row().id, { ...move, chargerId: OTHER_CHARGER }))).toMatchObject({
        status: 409,
        code: 'CHARGER_UNAVAILABLE',
      });
      expect(queryRaw.mock.calls[0]).toContain(OTHER_CHARGER);
      expect(reservation.updateMany).not.toHaveBeenCalled();
    });

    it.each([
      ['unknown or another client’s', null, 404, 'RESERVATION_NOT_FOUND'],
      ['cancelled', row({ status: 'CANCELLED' }), 409, 'RESERVATION_NOT_EDITABLE'],
      [
        'ongoing',
        row({ startsAt: new Date('2026-12-04T08:00:00Z'), endsAt: new Date('2026-12-04T10:00:00Z') }),
        409,
        'RESERVATION_NOT_EDITABLE',
      ],
    ])('refuses to move a reservation that is %s', async (_, existing, status, code) => {
      const { service, reservation, prisma } = setup();
      reservation.findFirst.mockResolvedValue(existing);
      expect(await errorOf(service.reschedule(OWNER, row().id, move))).toMatchObject({ status, code });
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('checks the booking rules for the new time', async () => {
      const { service, reservation } = setup();
      reservation.findFirst.mockResolvedValue(row());
      expect(await errorOf(service.reschedule(OWNER, row().id, { startsAt: '2026-12-05T10:45:00Z', hours: 2 }))).toMatchObject({
        status: 422,
        code: 'START_NOT_ALIGNED',
      });
    });

    it('refuses when the reservation started or was cancelled between reading and writing', async () => {
      const { service, reservation, notifications } = setup();
      reservation.findFirst.mockResolvedValue(row({ contactEmail: 'a@b.io' }));
      reservation.updateMany.mockResolvedValue({ count: 0 });
      expect(await errorOf(service.reschedule(OWNER, row().id, move))).toMatchObject({
        status: 409,
        code: 'RESERVATION_NOT_EDITABLE',
      });
      expect(notifications.notify).not.toHaveBeenCalled();
    });

    it('reports a taken slot without counting the reservation itself as a conflict', async () => {
      const { service, reservation } = setup();
      reservation.findFirst.mockResolvedValue(row());
      reservation.updateMany.mockRejectedValue(pgError('23P01'));

      expect(await errorOf(service.reschedule(OWNER, row().id, move))).toMatchObject({ status: 409, code: 'SLOT_TAKEN' });
      expect(reservation.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: expect.objectContaining({ id: { not: row().id } }) }),
      );
    });

    it('does not hide unexpected database errors', async () => {
      const { service, reservation } = setup();
      reservation.findFirst.mockResolvedValue(row());
      const failure = new Error('deadlock detected');
      reservation.updateMany.mockRejectedValue(failure);
      await expect(service.reschedule(OWNER, row().id, move)).rejects.toBe(failure);
    });
  });

  describe('notifications', () => {
    it('are skipped when the reservation has no contact', async () => {
      const { service, notifications } = setup();
      await service.create(OWNER, valid);
      expect(notifications.notify).not.toHaveBeenCalled();
    });

    it('never delay or fail the booking, even when delivery fails', async () => {
      const { service, notifications } = setup();
      notifications.notify.mockReturnValue(new Promise(() => {})); // never settles
      const result = await service.create(OWNER, { ...valid, contactEmail: 'a@b.io' });
      expect(result.replayed).toBe(false);

      notifications.notify.mockRejectedValue(new Error('provider down'));
      await expect(service.create(OWNER, { ...valid, contactEmail: 'a@b.io' })).resolves.toBeDefined();
    });

    it('carry the reservation, the contact and the booking language', async () => {
      const { service, notifications } = setup();
      await service.create(OWNER, { ...valid, contactEmail: 'a@b.io', contactPhone: '+48600700800' });
      expect(notifications.notify).toHaveBeenCalledWith({
        kind: 'CREATED',
        language: 'en',
        reservation: expect.objectContaining({
          // The point and its station, so the email says where exactly to plug in.
          charger: { code: 'LDN-01-2', stationName: "King's Cross", number: 2, address: 'York Way', city: 'London' },
        }),
        contact: { email: 'a@b.io', phone: '+48600700800' },
      });
    });

    it('remember the language of the booking for its later emails', async () => {
      const { service, reservation, notifications } = setup();
      await service.create(OWNER, { ...valid, contactEmail: 'a@b.io', language: 'pl' });
      expect(reservation.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ language: 'pl' }) }));
      expect(notifications.notify).toHaveBeenCalledWith(expect.objectContaining({ kind: 'CREATED', language: 'pl' }));
    });
  });
});
