import type { INestApplication } from '@nestjs/common';
import { APP_PIPE } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { createValidationPipe } from '../common/validation.js';
import { EnergyController } from './energy.controller.js';
import { EnergyService } from './energy.service.js';

/** HTTP-level tests: routing, query validation and the error format. The service is mocked. */
describe('EnergyController (HTTP)', () => {
  let app: INestApplication<App>;
  const energy = {
    getDailyMix: vi.fn().mockResolvedValue({ days: [] }),
    getChargingWindow: vi.fn().mockResolvedValue({ hours: 3 }),
    getForecastTimeline: vi.fn().mockResolvedValue({ intervals: [] }),
    getWindowShare: vi.fn().mockResolvedValue({ cleanShare: 62 }),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [EnergyController],
      providers: [
        { provide: EnergyService, useValue: energy },
        { provide: APP_PIPE, useFactory: createValidationPipe },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /energy/mix returns the daily mix', async () => {
    await request(app.getHttpServer()).get('/energy/mix').expect(200, { days: [] });
  });

  it('GET /energy/charging-window passes hours as a number', async () => {
    await request(app.getHttpServer()).get('/energy/charging-window?hours=3').expect(200);
    expect(energy.getChargingWindow).toHaveBeenCalledWith(3, undefined);
  });

  it('GET /energy/charging-window passes an optional day', async () => {
    await request(app.getHttpServer()).get('/energy/charging-window?hours=2&date=2026-12-05').expect(200);
    expect(energy.getChargingWindow).toHaveBeenCalledWith(2, '2026-12-05');
  });

  it.each([
    ['05.12.2026', 'date must be a calendar date in the format YYYY-MM-DD, e.g. 2026-12-04'],
    ['2026-02-30', 'date is not a valid date'],
  ])('rejects date=%j with 400', async (date, message) => {
    const response = await request(app.getHttpServer()).get(`/energy/charging-window?hours=2&date=${date}`).expect(400);
    expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED', message });
  });

  it.each([
    ['0', 'hours must be at least 1'],
    ['7', 'hours must be at most 6'],
    ['2.5', 'hours must be a whole number'],
    ['abc', 'hours must be a whole number'],
  ])('rejects hours=%j with 400 and a precise message', async (hours, message) => {
    const response = await request(app.getHttpServer()).get(`/energy/charging-window?hours=${hours}`).expect(400);
    expect(response.body).toMatchObject({ statusCode: 400, code: 'VALIDATION_FAILED', message });
  });

  it('rejects a missing hours parameter with a single clear message', async () => {
    const response = await request(app.getHttpServer()).get('/energy/charging-window').expect(400);
    expect(response.body.message).toBe('hours is required');
  });

  it('GET /energy/window-share passes the start and hours as a number', async () => {
    await request(app.getHttpServer())
      .get('/energy/window-share?startsAt=2026-12-06T10:30:00%2B01:00&hours=2')
      .expect(200, { cleanShare: 62 });
    expect(energy.getWindowShare).toHaveBeenCalledWith('2026-12-06T10:30:00+01:00', 2);
  });

  it.each([
    ['startsAt=2026-12-06T10:30:00&hours=2', 'startsAt must be an ISO 8601 date-time with a time zone'],
    ['hours=2', 'startsAt is required'],
    ['startsAt=2026-12-06T10:30:00Z&hours=7', 'hours must be at most 6'],
    ['startsAt=2026-12-06T10:30:00Z', 'hours is required'],
  ])('rejects /energy/window-share?%s with 400', async (query, message) => {
    const response = await request(app.getHttpServer()).get(`/energy/window-share?${query}`).expect(400);
    expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(response.body.message).toContain(message);
  });

  it('rejects unknown query parameters', async () => {
    await request(app.getHttpServer()).get('/energy/charging-window?hours=2&foo=1').expect(400);
  });
});
