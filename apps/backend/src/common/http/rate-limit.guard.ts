import { type CanActivate, type ExecutionContext, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import type { EnvironmentVariables } from '../../config/env.validation.js';
import { apiError } from '../api-error.js';
import { CLOCK, type Clock } from '../clock.js';
import { FixedWindowLimiter } from '../rate-limit.js';

const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const MINUTE_MS = 60_000;
/** All clients together may change this many times more than one client: a cap that no spoofed address escapes. */
const GLOBAL_WRITE_FACTOR = 6;

/**
 * Limits requests per client IP address and minute, separately for changes
 * (bookings, changes, cancellations) and reads, plus a cap on changes from
 * all clients together. Over the limit: 429 RATE_LIMITED with Retry-After.
 * The health check is never limited (the hosting platform polls it).
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  private readonly limiter: FixedWindowLimiter;
  private readonly writesPerMinute: number;
  private readonly readsPerMinute: number;

  constructor(@Inject(CLOCK) clock: Clock, config: ConfigService<EnvironmentVariables, true>) {
    this.limiter = new FixedWindowLimiter(clock, MINUTE_MS);
    this.writesPerMinute = config.get('RATE_LIMIT_WRITES_PER_MINUTE', { infer: true });
    this.readsPerMinute = config.get('RATE_LIMIT_READS_PER_MINUTE', { infer: true });
  }

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    if (request.path === '/health') return true;

    // Behind the hosting proxy this is the client address (see TRUST_PROXY_HOPS).
    const ip = request.ip ?? 'unknown';
    const write = WRITE_METHODS.has(request.method);
    const checks: [string, number][] = write
      ? [
          [`write:${ip}`, this.writesPerMinute],
          ['write:*', this.writesPerMinute * GLOBAL_WRITE_FACTOR],
        ]
      : [[`read:${ip}`, this.readsPerMinute]];

    for (const [key, limit] of checks) {
      const result = this.limiter.hit(key, limit);
      if (!result.allowed) {
        http.getResponse<Response>().setHeader('Retry-After', String(result.retryAfterSeconds));
        throw apiError(HttpStatus.TOO_MANY_REQUESTS, 'RATE_LIMITED', 'Too many requests. Try again in a moment.', {
          retryAfterSeconds: result.retryAfterSeconds,
        });
      }
    }
    return true;
  }
}
