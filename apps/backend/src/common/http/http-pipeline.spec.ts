import { Controller, Get, type INestApplication, Module, NotImplementedException, Post, Body } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { apiError } from '../api-error.js';
import { createValidationPipe } from '../validation.js';
import { AllExceptionsFilter } from './all-exceptions.filter.js';
import { requestIdMiddleware } from './request-id.js';

@Controller('probe')
class ProbeController {
  @Get('ok')
  ok() {
    return { ok: true };
  }

  @Get('api-error')
  apiError() {
    throw apiError(409, 'SLOT_TAKEN', 'taken', { conflicts: [] });
  }

  @Get('crash')
  crash() {
    throw new Error('database password is hunter2');
  }

  @Get('nest-error')
  nestError() {
    throw new NotImplementedException();
  }

  @Post('echo')
  echo(@Body() body: unknown) {
    return body;
  }
}

@Module({
  controllers: [ProbeController],
  providers: [
    { provide: APP_PIPE, useFactory: createValidationPipe },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
class ProbeModule {}

/** The request pipeline: request id and one error format for every kind of failure. */
describe('HTTP pipeline', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [ProbeModule] }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.use(requestIdMiddleware);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('generates a request id and echoes a valid incoming one', async () => {
    const generated = await request(app.getHttpServer()).get('/probe/ok').expect(200);
    expect(generated.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);

    const echoed = await request(app.getHttpServer()).get('/probe/ok').set('X-Request-Id', 'abc-123').expect(200);
    expect(echoed.headers['x-request-id']).toBe('abc-123');

    const unsafe = await request(app.getHttpServer()).get('/probe/ok').set('X-Request-Id', 'a b <script>').expect(200);
    expect(unsafe.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('keeps API errors as they are and adds the request id', async () => {
    const response = await request(app.getHttpServer()).get('/probe/api-error').set('X-Request-Id', 'req-1').expect(409);
    expect(response.body).toEqual({ statusCode: 409, code: 'SLOT_TAKEN', message: 'taken', details: { conflicts: [] }, requestId: 'req-1' });
  });

  it('hides unexpected errors behind a generic 500', async () => {
    const response = await request(app.getHttpServer()).get('/probe/crash').expect(500);
    expect(response.body).toMatchObject({ statusCode: 500, code: 'INTERNAL_ERROR', message: 'Something went wrong on our side.' });
    expect(JSON.stringify(response.body)).not.toContain('hunter2');
    expect(response.body.requestId).toBe(response.headers['x-request-id']);
  });

  it('gives framework errors a code too', async () => {
    const notFound = await request(app.getHttpServer()).get('/probe/nope').expect(404);
    expect(notFound.body).toMatchObject({ code: 'NOT_FOUND' });
    const notImplemented = await request(app.getHttpServer()).get('/probe/nest-error').expect(501);
    expect(notImplemented.body).toMatchObject({ code: 'INTERNAL_ERROR' });
  });

  it('answers malformed JSON with 400 INVALID_JSON', async () => {
    const response = await request(app.getHttpServer())
      .post('/probe/echo')
      .set('Content-Type', 'application/json')
      .send('{"chargerId": ')
      .expect(400);
    expect(response.body).toMatchObject({ code: 'INVALID_JSON', message: 'The request body is not valid JSON.' });
  });
});
