import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ChargersModule } from './chargers/chargers.module.js';
import { CommonModule } from './common/common.module.js';
import { AllExceptionsFilter } from './common/http/all-exceptions.filter.js';
import { RateLimitGuard } from './common/http/rate-limit.guard.js';
import { createValidationPipe } from './common/validation.js';
import { validateEnv } from './config/env.validation.js';
import { EnergyModule } from './energy/energy.module.js';
import { HealthController } from './health/health.controller.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { ReservationsModule } from './reservations/reservations.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true, validate: validateEnv }),
    CommonModule,
    PrismaModule,
    EnergyModule,
    ChargersModule,
    ReservationsModule,
  ],
  controllers: [HealthController],
  // Registered as providers (not in main.ts) so e2e tests get the same validation and error format.
  providers: [
    { provide: APP_PIPE, useFactory: createValidationPipe },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_GUARD, useClass: RateLimitGuard },
  ],
})
export class AppModule {}
