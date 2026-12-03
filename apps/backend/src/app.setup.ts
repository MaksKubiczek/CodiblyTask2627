import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CLIENT_ID_HEADER } from './common/client-id.js';
import type { EnvironmentVariables } from './config/env.validation.js';

/** HTTP-level setup shared by main.ts and the e2e tests, so tests hit the same routes. */
export function configureApp(app: INestApplication): void {
  const config = app.get<ConfigService<EnvironmentVariables, true>>(ConfigService);
  app.setGlobalPrefix('api', { exclude: ['health'] });
  app.enableCors({
    origin: config.get('CORS_ORIGINS', { infer: true }),
    allowedHeaders: ['Content-Type', CLIENT_ID_HEADER],
  });
}
