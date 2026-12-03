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
    [chargerA, chargerB] = chargers.body.map((c: { id: string }) => c.id);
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

  it('accepts exactly one of two concurrent bookings of the same slot', async () => {
    const results = await Promise.all([book(alice, chargerB, at(6), 2), book(bob, chargerB, at(7), 2)]);
    expect(results.map((r) => r.status).toSorted((a, b) => a - b)).toEqual([201, 409]);
  });
});
