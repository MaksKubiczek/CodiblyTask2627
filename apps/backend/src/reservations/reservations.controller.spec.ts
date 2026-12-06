import type { INestApplication } from '@nestjs/common';
import { APP_PIPE } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createValidationPipe } from '../common/validation.js';
import { ReservationsController } from './reservations.controller.js';
import { ReservationsService } from './reservations.service.js';

/** HTTP contract: client identification and request validation. The service is mocked. */
describe('ReservationsController (HTTP)', () => {
  let app: INestApplication<App>;
  const clientId = '6f1c2b0e-4a8d-4e3b-9a51-0c2d7e9f1a23';
  const valid = { chargerId: '44d69b5e-7f09-4d40-865f-8722aafb0fdf', startsAt: '2026-12-04T10:00:00Z', hours: 2 };
  const service = {
    listForOwner: vi.fn().mockResolvedValue([]),
    create: vi.fn().mockResolvedValue({ reservation: { id: 'r1' }, replayed: false }),
    cancel: vi.fn().mockResolvedValue({ id: 'r1', status: 'CANCELLED' }),
    reschedule: vi.fn().mockResolvedValue({ id: 'r1' }),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [ReservationsController],
      providers: [
        { provide: ReservationsService, useValue: service },
        { provide: APP_PIPE, useFactory: createValidationPipe },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  const post = (body: object, id: string | null = clientId) => {
    const req = request(app.getHttpServer()).post('/reservations');
    return (id ? req.set('X-Client-Id', id) : req).send(body);
  };

  describe('client identification', () => {
    it.each([null, 'not-a-uuid'])('rejects a request with X-Client-Id = %j', async (id) => {
      const response = await post(valid, id).expect(400);
      expect(response.body.code).toBe('CLIENT_ID_REQUIRED');
      expect(service.create).not.toHaveBeenCalled();
    });

    it('passes the normalised client id to the service', async () => {
      await request(app.getHttpServer()).get('/reservations').set('X-Client-Id', clientId.toUpperCase()).expect(200);
      expect(service.listForOwner).toHaveBeenCalledWith(clientId);
    });
  });

  describe('POST /reservations', () => {
    it('creates a reservation with 201', async () => {
      await post(valid).expect(201, { id: 'r1' });
      expect(service.create).toHaveBeenCalledWith(clientId, valid, undefined);
    });

    it('passes the Idempotency-Key and answers a replay with 200 and a header', async () => {
      service.create.mockResolvedValueOnce({ reservation: { id: 'r1' }, replayed: true });
      const key = '1f0c8a52-6b3e-4d7a-9c21-8e5f4b3a2d10';
      const response = await post(valid).set('Idempotency-Key', key).expect(200, { id: 'r1' });
      expect(response.headers['idempotent-replayed']).toBe('true');
      expect(service.create).toHaveBeenCalledWith(clientId, valid, key);
    });

    it.each(['short', 'has spaces in it', 'x'.repeat(65)])('rejects Idempotency-Key %j with 400', async (key) => {
      const response = await post(valid).set('Idempotency-Key', key).expect(400);
      expect(response.body.code).toBe('INVALID_IDEMPOTENCY_KEY');
    });

    it.each([
      ['missing chargerId', { ...valid, chargerId: undefined }, 'chargerId is required'],
      ['invalid chargerId', { ...valid, chargerId: 'abc' }, 'chargerId must be a UUID'],
      ['startsAt without a time zone', { ...valid, startsAt: '2026-12-04T10:00' }, 'startsAt must be an ISO 8601'],
      ['impossible date', { ...valid, startsAt: '2026-02-30T10:00:00Z' }, 'startsAt is not a valid date'],
      ['7 hours', { ...valid, hours: 7 }, 'hours must be at most 6'],
      ['fractional hours', { ...valid, hours: 1.5 }, 'hours must be a whole number'],
      ['hours as text', { ...valid, hours: '2' }, 'hours must be a whole number'],
      ['an unknown field', { ...valid, endsAt: '2026-12-04T12:00:00Z' }, 'property endsAt should not exist'],
    ])('rejects %s with 400', async (_, body, message) => {
      const response = await post(body).expect(400);
      expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
      expect(response.body.message).toContain(message);
    });
  });

  describe('contact details', () => {
    it('normalises the email and the phone number', async () => {
      await post({ ...valid, contactEmail: '  Maks@Example.COM ', contactPhone: '+48 (600) 700-800' }).expect(201);
      expect(service.create).toHaveBeenLastCalledWith(
        clientId,
        { ...valid, contactEmail: 'maks@example.com', contactPhone: '+48600700800' },
        undefined,
      );
    });

    it('turns a 00 prefix into + and treats empty values as not given', async () => {
      await post({ ...valid, contactEmail: '', contactPhone: '0044 7700 900123' }).expect(201);
      const dto = service.create.mock.lastCall?.[1];
      expect(dto).toMatchObject({ contactPhone: '+447700900123' });
      expect(dto.contactEmail).toBeUndefined();
    });

    it.each([
      ['an invalid email', { contactEmail: 'maks@' }, 'contactEmail must be a valid email address'],
      ['a too long email', { contactEmail: `${'a'.repeat(250)}@x.io` }, 'contactEmail must be at most 254 characters'],
      ['a phone without a country code', { contactPhone: '600 700 800' }, 'contactPhone must be an international phone number'],
      ['a phone with letters', { contactPhone: '+48 600 CALL ME' }, 'contactPhone must be an international phone number'],
      ['a too short phone', { contactPhone: '+48 600' }, 'contactPhone must be an international phone number'],
      ['an unsupported email language', { language: 'de' }, 'language must be one of: en, pl'],
    ])('rejects %s with 400', async (_, extra, message) => {
      const response = await post({ ...valid, ...extra }).expect(400);
      expect(response.body.message).toContain(message);
    });
  });

  it('accepts the language of the app for the emails', async () => {
    await post({ ...valid, language: 'pl' }).expect(201);
    expect(service.create.mock.lastCall?.[1]).toMatchObject({ language: 'pl' });
  });

  describe('PATCH /reservations/:id', () => {
    const id = '0b6f3c1e-2d4a-4f5b-8c7d-9e0f1a2b3c4d';
    const patch = (body: object) =>
      request(app.getHttpServer()).patch(`/reservations/${id}`).set('X-Client-Id', clientId).send(body);

    it('moves the reservation of the client', async () => {
      const body = { startsAt: '2026-12-05T10:00:00Z', hours: 3 };
      await patch(body).expect(200, { id: 'r1' });
      expect(service.reschedule).toHaveBeenCalledWith(clientId, id, body);
    });

    it.each([
      ['missing startsAt', { hours: 2 }, 'startsAt is required'],
      ['missing hours', { startsAt: '2026-12-05T10:00:00Z' }, 'hours is required'],
      ['an invalid charger', { startsAt: '2026-12-05T10:00:00Z', hours: 2, chargerId: 'x' }, 'chargerId must be a UUID'],
      ['contact changes', { startsAt: '2026-12-05T10:00:00Z', hours: 2, contactEmail: 'a@b.io' }, 'property contactEmail should not exist'],
    ])('rejects %s with 400', async (_, body, message) => {
      const response = await patch(body).expect(400);
      expect(response.body.message).toContain(message);
    });
  });

  describe('DELETE /reservations/:id', () => {
    it('cancels the reservation of the client', async () => {
      const id = '0b6f3c1e-2d4a-4f5b-8c7d-9e0f1a2b3c4d';
      await request(app.getHttpServer()).delete(`/reservations/${id}`).set('X-Client-Id', clientId).expect(200);
      expect(service.cancel).toHaveBeenCalledWith(clientId, id);
    });

    it('rejects an id that is not a UUID', async () => {
      const response = await request(app.getHttpServer())
        .delete('/reservations/123')
        .set('X-Client-Id', clientId)
        .expect(400);
      expect(response.body.code).toBe('VALIDATION_FAILED');
    });
  });
});
