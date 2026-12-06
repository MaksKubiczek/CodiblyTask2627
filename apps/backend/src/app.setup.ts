import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CLIENT_ID_HEADER } from './common/client-id.js';
import { accessLogMiddleware } from './common/http/access-log.js';
import { IDEMPOTENCY_KEY_HEADER, IDEMPOTENT_REPLAYED_HEADER } from './common/http/idempotency-key.js';
import { REQUEST_ID_HEADER, requestIdMiddleware } from './common/http/request-id.js';
import type { EnvironmentVariables } from './config/env.validation.js';

/**
 * HTTP-level setup shared by main.ts and the e2e tests, so tests hit the same routes.
 *
 * Request pipeline (in order):
 *   1. requestIdMiddleware  - every request gets an id (X-Request-Id)
 *   2. accessLogMiddleware  - one log line per request
 *   3. CORS
 *   4. guards (RateLimitGuard: 429 over the limit) / pipes (global ValidationPipe, see AppModule) / controller
 *   5. AllExceptionsFilter  - every error in one format, with the request id (see AppModule)
 * Cross-cutting concerns added later (e.g. auth) belong to this pipeline, not to controllers.
 */
export function configureApp(app: INestApplication): void {
  const config = app.get<ConfigService<EnvironmentVariables, true>>(ConfigService);
  // The hosting proxy appends the client address to X-Forwarded-For; trusting exactly its hops makes
  // request.ip the client (for the rate limit) without letting a client pick its own address.
  const hops = config.get('TRUST_PROXY_HOPS', { infer: true });
  if (hops > 0) (app.getHttpAdapter().getInstance() as { set(setting: string, value: unknown): void }).set('trust proxy', hops);
  app.use(requestIdMiddleware, accessLogMiddleware);
  app.setGlobalPrefix('api', { exclude: ['health'] });
  app.enableCors({
    origin: config.get('CORS_ORIGINS', { infer: true }),
    allowedHeaders: ['Content-Type', CLIENT_ID_HEADER, IDEMPOTENCY_KEY_HEADER, REQUEST_ID_HEADER],
    exposedHeaders: [REQUEST_ID_HEADER, IDEMPOTENT_REPLAYED_HEADER],
  });
}
