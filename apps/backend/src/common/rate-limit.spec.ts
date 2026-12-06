import type { ExecutionContext, HttpException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation.js';
import { RateLimitGuard } from './http/rate-limit.guard.js';
import { FixedWindowLimiter } from './rate-limit.js';

/** A clock the test moves forward. */
function manualClock(start = Date.parse('2026-12-06T10:00:00Z')) {
  let now = start;
  return { now: () => new Date(now), advance: (ms: number) => (now += ms) };
}

describe('FixedWindowLimiter', () => {
  it('allows up to the limit per key and window, then tells how long to wait', () => {
    const clock = manualClock();
    const limiter = new FixedWindowLimiter(clock, 60_000);
    expect(limiter.hit('a', 2)).toEqual({ allowed: true, retryAfterSeconds: 0 });
    expect(limiter.hit('a', 2).allowed).toBe(true);
    clock.advance(15_000);
    expect(limiter.hit('a', 2)).toEqual({ allowed: false, retryAfterSeconds: 45 });
    // Another key has its own window.
    expect(limiter.hit('b', 2).allowed).toBe(true);
  });

  it('starts a new window once the old one is over', () => {
    const clock = manualClock();
    const limiter = new FixedWindowLimiter(clock, 60_000);
    limiter.hit('a', 1);
    expect(limiter.hit('a', 1).allowed).toBe(false);
    clock.advance(60_000);
    expect(limiter.hit('a', 1).allowed).toBe(true);
  });

  it('checks for room without counting', () => {
    const limiter = new FixedWindowLimiter(manualClock(), 60_000);
    expect(limiter.hasRoom('a', 1)).toBe(true);
    expect(limiter.hasRoom('a', 1)).toBe(true);
    limiter.hit('a', 1);
    expect(limiter.hasRoom('a', 1)).toBe(false);
  });
});

describe('RateLimitGuard', () => {
  const config = (writes: number, reads: number) =>
    ({
      get: (name: string) => ({ RATE_LIMIT_WRITES_PER_MINUTE: writes, RATE_LIMIT_READS_PER_MINUTE: reads })[name],
    }) as unknown as ConfigService<EnvironmentVariables, true>;

  function context(method: string, ip: string, path = '/api/reservations') {
    const setHeader = vi.fn();
    const ctx = {
      switchToHttp: () => ({ getRequest: () => ({ method, ip, path }), getResponse: () => ({ setHeader }) }),
    } as unknown as ExecutionContext;
    return { ctx, setHeader };
  }

  const refusal = (guard: RateLimitGuard, ctx: ExecutionContext) => {
    try {
      guard.canActivate(ctx);
    } catch (error) {
      return (error as HttpException).getResponse();
    }
    throw new Error('expected a refusal');
  };

  it('refuses changes over the limit per IP with 429, Retry-After and the wait in seconds', () => {
    const guard = new RateLimitGuard(manualClock(), config(2, 100));
    expect(guard.canActivate(context('POST', '1.1.1.1').ctx)).toBe(true);
    expect(guard.canActivate(context('DELETE', '1.1.1.1').ctx)).toBe(true);
    const { ctx, setHeader } = context('PATCH', '1.1.1.1');
    expect(refusal(guard, ctx)).toMatchObject({ statusCode: 429, code: 'RATE_LIMITED', details: { retryAfterSeconds: 60 } });
    expect(setHeader).toHaveBeenCalledWith('Retry-After', '60');
    // Another address and reads are counted separately.
    expect(guard.canActivate(context('POST', '2.2.2.2').ctx)).toBe(true);
    expect(guard.canActivate(context('GET', '1.1.1.1').ctx)).toBe(true);
  });

  it('caps changes from all addresses together, so new addresses do not escape it', () => {
    const guard = new RateLimitGuard(manualClock(), config(1, 100));
    for (let i = 0; i < 6; i++) expect(guard.canActivate(context('POST', `10.0.0.${i}`).ctx)).toBe(true);
    expect(refusal(guard, context('POST', '10.0.0.99').ctx)).toMatchObject({ code: 'RATE_LIMITED' });
  });

  it('limits reads separately and never the health check', () => {
    const guard = new RateLimitGuard(manualClock(), config(10, 1));
    expect(guard.canActivate(context('GET', '1.1.1.1').ctx)).toBe(true);
    expect(refusal(guard, context('GET', '1.1.1.1').ctx)).toMatchObject({ code: 'RATE_LIMITED' });
    for (let i = 0; i < 5; i++) expect(guard.canActivate(context('GET', '1.1.1.1', '/health').ctx)).toBe(true);
  });
});
