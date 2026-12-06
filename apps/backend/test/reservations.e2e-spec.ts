/**
 * Reservations end to end: HTTP → service → PostgreSQL (incl. the exclusion
 * constraint). Uses the database in DATABASE_URL; every reservation created
 * here belongs to random test client ids and is deleted afterwards. Slots are
 * ~20 days ahead so they do not collide with real bookings.
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/app.setup.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

const HOUR = 60 * 60 * 1000;

describe('Reservations (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const alice = randomUUID();
  const bob = randomUUID();
  let chargerA: string;
  let chargerB: string;
  let outOfService: string;
  // A full hour ~20 days ahead, in UTC.
  const base = new Date(Math.ceil((Date.now() + 20 * 24 * HOUR) / HOUR) * HOUR);
  const at = (hoursFromBase: number) => new Date(base.getTime() + hoursFromBase * HOUR).toISOString();

  const book = (clientId: string, chargerId: string, startsAt: string, hours: number) =>
    request(app.getHttpServer())
      .post('/api/reservations')
      .set('X-Client-Id', clientId)
      .send({ chargerId, startsAt, hours });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    const chargers = await request(app.getHttpServer()).get('/api/chargers').expect(200);
    expect(chargers.body.length).toBeGreaterThanOrEqual(3);
    const available = chargers.body.filter((c: { status: string }) => c.status === 'AVAILABLE');
    [chargerA, chargerB] = available.map((c: { id: string }) => c.id);
    outOfService = chargers.body.find((c: { status: string }) => c.status === 'OUT_OF_SERVICE')?.id;
    expect(outOfService).toBeDefined();
  });

  afterAll(async () => {
    await prisma.reservation.deleteMany({ where: { ownerId: { in: [alice, bob] } } });
    await app.close();
  });

  it('creates a reservation', async () => {
    const response = await book(alice, chargerA, at(0), 2).expect(201);
    expect(response.body).toMatchObject({
      charger: { id: chargerA },
      startsAt: at(0),
      endsAt: at(2),
      hours: 2,
      status: 'ACTIVE',
      state: 'UPCOMING',
    });
  });

  it('rejects an overlapping reservation of the same charger with 409 and the conflicting slot', async () => {
    const response = await book(bob, chargerA, at(1), 2).expect(409);
    expect(response.body).toMatchObject({
      code: 'SLOT_TAKEN',
      details: { conflicts: [{ startsAt: at(0), endsAt: at(2) }] },
    });
  });

  it('allows a back-to-back reservation and the same time on another charger', async () => {
    await book(bob, chargerA, at(2), 1).expect(201);
    await book(bob, chargerB, at(0), 2).expect(201);
  });

  it('rejects a reservation in the past with 422', async () => {
    const response = await book(alice, chargerA, new Date(Date.now() - HOUR).toISOString().slice(0, 13) + ':00:00Z', 1);
    expect(response.status).toBe(422);
    expect(response.body.code).toBe('START_IN_PAST');
  });

  it('answers 404 for an unknown charger', async () => {
    const response = await book(alice, randomUUID(), at(10), 1).expect(404);
    expect(response.body.code).toBe('CHARGER_NOT_FOUND');
  });

  it('lists only the reservations of the calling client', async () => {
    const mine = await request(app.getHttpServer()).get('/api/reservations').set('X-Client-Id', alice).expect(200);
    expect(mine.body).toHaveLength(1);

    const bobs = await request(app.getHttpServer()).get('/api/reservations').set('X-Client-Id', bob).expect(200);
    expect(bobs.body.map((r: { startsAt: string }) => r.startsAt)).toEqual([at(0), at(2)]);
  });

  it('shows the occupancy of a charger without disclosing owners', async () => {
    const response = await request(app.getHttpServer())
      .get(`/api/chargers/${chargerA}/occupancy`)
      .query({ from: at(-1), to: at(5) })
      .expect(200);
    expect(response.body.reserved).toEqual([
      { startsAt: at(0), endsAt: at(2) },
      { startsAt: at(2), endsAt: at(3) },
    ]);
  });

  it('cancels only own reservations, idempotently, and frees the slot', async () => {
    const [reservation] = (
      await request(app.getHttpServer()).get('/api/reservations').set('X-Client-Id', alice)
    ).body as { id: string }[];
    const cancel = (clientId: string) =>
      request(app.getHttpServer()).delete(`/api/reservations/${reservation.id}`).set('X-Client-Id', clientId);

    expect((await cancel(bob).expect(404)).body.code).toBe('RESERVATION_NOT_FOUND');
    expect((await cancel(alice).expect(200)).body).toMatchObject({ status: 'CANCELLED', state: 'CANCELLED' });
    await cancel(alice).expect(200);

    await book(bob, chargerA, at(1), 1).expect(201);
  });

  it('creates one reservation for a double click (same Idempotency-Key)', async () => {
    const key = randomUUID();
    const send = () => book(alice, chargerA, at(30), 2).set('Idempotency-Key', key);
    const [first, second] = await Promise.all([send(), send()]);

    expect([first.status, second.status].toSorted((a, b) => a - b)).toEqual([200, 201]);
    expect(first.body.id).toBe(second.body.id);
    const replay = first.status === 200 ? first : second;
    expect(replay.headers['idempotent-replayed']).toBe('true');

    // A later retry (e.g. after a timeout) still returns the same reservation.
    const retry = await send().expect(200);
    expect(retry.body.id).toBe(first.body.id);
    const mine = await request(app.getHttpServer()).get('/api/reservations').set('X-Client-Id', alice);
    expect(mine.body.filter((r: { startsAt: string }) => r.startsAt === at(30))).toHaveLength(1);
  });

  it('rejects an Idempotency-Key reused for a different booking', async () => {
    const key = randomUUID();
    await book(bob, chargerA, at(40), 1).set('Idempotency-Key', key).expect(201);
    const response = await book(bob, chargerA, at(42), 1).set('Idempotency-Key', key).expect(422);
    expect(response.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('refuses to book a charger that is out of service', async () => {
    const response = await book(alice, outOfService, at(50), 1).expect(409);
    expect(response.body.code).toBe('CHARGER_UNAVAILABLE');
  });

  it('reports which chargers are free for a slot', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/chargers/availability')
      .query({ startsAt: at(0), hours: 1 })
      .expect(200);
    const byId = new Map(response.body.chargers.map((c: { chargerId: string }) => [c.chargerId, c]));
    expect(byId.get(chargerB)).toMatchObject({ available: false, reason: 'RESERVED' });
    expect(byId.get(outOfService)).toMatchObject({ available: false, reason: 'OUT_OF_SERVICE' });
  });

  describe('stations with several charging points', () => {
    type Station = { id: string; code: string; chargers: { id: string; code: string; number: number; status: string }[] };
    let station: Station;

    beforeAll(async () => {
      const response = await request(app.getHttpServer()).get('/api/stations').expect(200);
      // A working station with at least two bookable points.
      station = response.body.find(
        (s: Station) => s.chargers.filter((c) => c.status === 'AVAILABLE').length >= 2,
      );
      expect(station).toBeDefined();
    });

    it('lists stations with their points numbered from 1, coded "<station>-<number>"', () => {
      expect(station.chargers.map((c) => c.number)).toEqual(station.chargers.map((_, i) => i + 1));
      for (const point of station.chargers) expect(point.code).toBe(`${station.code}-${point.number}`);
    });

    it('lets two drivers book two points of one station for the same time, but not the same point', async () => {
      const [first, second] = station.chargers.filter((c) => c.status === 'AVAILABLE');
      const one = await book(alice, first.id, at(60), 2).expect(201);
      expect(one.body.charger).toMatchObject({ number: first.number, stationCode: station.code });
      await book(bob, second.id, at(60), 2).expect(201);
      const clash = await book(bob, first.id, at(61), 1).expect(409);
      expect(clash.body.code).toBe('SLOT_TAKEN');
    });

    it('gives every point with its station in the flat list', async () => {
      const response = await request(app.getHttpServer()).get('/api/chargers').expect(200);
      const point = response.body.find((c: { id: string }) => c.id === station.chargers[0].id);
      expect(point).toMatchObject({ stationId: station.id, stationCode: station.code, number: 1 });
    });
  });

  it('answers errors in one format with a request id', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/reservations')
      .set('X-Client-Id', alice)
      .set('Content-Type', 'application/json')
      .send('{"hours": ')
      .expect(400);
    expect(response.body).toMatchObject({ code: 'INVALID_JSON', requestId: response.headers['x-request-id'] });
  });

  it('stores the contact details given with a booking', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/reservations')
      .set('X-Client-Id', alice)
      .send({ chargerId: chargerA, startsAt: at(80), hours: 1, contactEmail: 'Alice@Example.com', contactPhone: '+44 7700 900123' })
      .expect(201);
    expect(response.body.contact).toEqual({ email: 'alice@example.com', phone: '+447700900123' });
  });

  describe('rescheduling', () => {
    const move = (clientId: string, id: string, body: object) =>
      request(app.getHttpServer()).patch(`/api/reservations/${id}`).set('X-Client-Id', clientId).send(body);

    it('moves a reservation, also onto a slot overlapping its own old time', async () => {
      const { body: created } = await book(alice, chargerA, at(100), 2).expect(201);
      const moved = await move(alice, created.id, { startsAt: at(101), hours: 3 }).expect(200);
      expect(moved.body).toMatchObject({ id: created.id, startsAt: at(101), endsAt: at(104), hours: 3, charger: { id: chargerA } });

      // The old time is free again, the new one is taken.
      await book(bob, chargerA, at(100), 1).expect(201);
      expect((await book(bob, chargerA, at(103), 1).expect(409)).body.code).toBe('SLOT_TAKEN');
    });

    it('moves a reservation to another charger', async () => {
      const { body: created } = await book(alice, chargerA, at(110), 1).expect(201);
      const moved = await move(alice, created.id, { chargerId: chargerB, startsAt: at(110), hours: 1 }).expect(200);
      expect(moved.body.charger.id).toBe(chargerB);
    });

    it("refuses a taken slot, an out-of-service charger, someone else's or a cancelled reservation", async () => {
      const { body: created } = await book(alice, chargerA, at(120), 1).expect(201);
      await book(bob, chargerA, at(122), 1).expect(201);

      expect((await move(alice, created.id, { startsAt: at(122), hours: 1 }).expect(409)).body.code).toBe('SLOT_TAKEN');
      expect((await move(alice, created.id, { chargerId: outOfService, startsAt: at(120), hours: 1 }).expect(409)).body.code).toBe(
        'CHARGER_UNAVAILABLE',
      );
      expect((await move(bob, created.id, { startsAt: at(124), hours: 1 }).expect(404)).body.code).toBe('RESERVATION_NOT_FOUND');
      expect((await move(alice, created.id, { startsAt: at(-24 * 30), hours: 1 }).expect(422)).body.code).toBe('START_IN_PAST');

      await request(app.getHttpServer()).delete(`/api/reservations/${created.id}`).set('X-Client-Id', alice).expect(200);
      expect((await move(alice, created.id, { startsAt: at(124), hours: 1 }).expect(409)).body.code).toBe('RESERVATION_NOT_EDITABLE');
    });
  });

  it('accepts exactly one of two concurrent bookings of the same slot', async () => {
    const results = await Promise.all([book(alice, chargerB, at(6), 2), book(bob, chargerB, at(7), 2)]);
    expect(results.map((r) => r.status).toSorted((a, b) => a - b)).toEqual([201, 409]);
  });
});
