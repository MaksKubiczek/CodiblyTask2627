/**
 * Abuse protection and the booking language end to end: HTTP → guard / service → PostgreSQL.
 * The app is built with low limits (set before the app module is imported, as it reads its
 * configuration on import), so every write below is counted against a budget of six per minute.
 * Reservations belong to a random test client ~25 days ahead and are deleted afterwards.
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import type { PrismaService } from '../src/prisma/prisma.service.js';

const HOUR = 60 * 60 * 1000;
const WRITES_PER_MINUTE = 6;

describe('Abuse protection and booking language (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const client = randomUUID();
  let chargerId: string;
  const base = new Date(Math.ceil((Date.now() + 25 * 24 * HOUR) / HOUR) * HOUR);
  const at = (hoursFromBase: number) => new Date(base.getTime() + hoursFromBase * HOUR).toISOString();

  const book = (startsAt: string, extra: Record<string, unknown> = {}) =>
    request(app.getHttpServer())
      .post('/api/reservations')
      .set('X-Client-Id', client)
      .send({ chargerId, startsAt, hours: 1, ...extra });

  beforeAll(async () => {
    process.env.MAX_ACTIVE_RESERVATIONS = '2';
    process.env.RATE_LIMIT_WRITES_PER_MINUTE = String(WRITES_PER_MINUTE);
    process.env.RATE_LIMIT_READS_PER_MINUTE = '1000';
    process.env.TRUST_PROXY_HOPS = '0';
    const { Test } = await import('@nestjs/testing');
    const { AppModule } = await import('../src/app.module.js');
    const { configureApp } = await import('../src/app.setup.js');
    const { PrismaService } = await import('../src/prisma/prisma.service.js');

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);

    const chargers = await request(app.getHttpServer()).get('/api/chargers').expect(200);
    chargerId = chargers.body.find((c: { status: string }) => c.status === 'AVAILABLE').id;
  });

  afterAll(async () => {
    await prisma?.reservation.deleteMany({ where: { ownerId: client } });
    await app?.close();
  });

  // The writes below run in order and use exactly the per-minute budget before the last test.
  let first: string;

  it('stores the language a reservation was booked in, English by default (writes 1–2)', async () => {
    first = (await book(at(0), { language: 'pl' }).expect(201)).body.id;
    const second = (await book(at(2)).expect(201)).body.id;

    const rows = await prisma.reservation.findMany({
      where: { id: { in: [first, second] } },
      select: { id: true, language: true },
    });
    expect(Object.fromEntries(rows.map((row) => [row.id, row.language]))).toEqual({ [first]: 'pl', [second]: 'en' });
  });

  it('refuses more active reservations than one client may hold (write 3)', async () => {
    const response = await book(at(4)).expect(422);
    expect(response.body).toMatchObject({ code: 'TOO_MANY_RESERVATIONS', details: { limit: 2 } });
  });

  it('rejects a language the emails are not written in (write 4)', async () => {
    const response = await book(at(4), { language: 'de' }).expect(400);
    expect(response.body.code).toBe('VALIDATION_FAILED');
  });

  it('frees a place for a new reservation once one is cancelled (writes 5–6)', async () => {
    await request(app.getHttpServer()).delete(`/api/reservations/${first}`).set('X-Client-Id', client).expect(200);
    await book(at(4)).expect(201);
  });

  it('answers 429 over the write limit, also with a made-up X-Forwarded-For; reads and health still work', async () => {
    const response = await book(at(6)).set('X-Forwarded-For', '203.0.113.7').expect(429);
    expect(response.body).toMatchObject({ code: 'RATE_LIMITED', details: { retryAfterSeconds: expect.any(Number) } });
    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);

    await request(app.getHttpServer()).get('/api/stations').expect(200);
    await request(app.getHttpServer()).get('/health').expect(200);
  });
});
