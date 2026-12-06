import type { Clock } from './clock.js';

export interface LimitResult {
  allowed: boolean;
  /** Seconds until the window of this key starts again (0 when allowed). */
  retryAfterSeconds: number;
}

/**
 * Fixed-window counters kept in memory: "at most `limit` hits per key in each
 * window". Enough for one API instance (the deployment runs one); several
 * instances would need a shared store such as Redis. Counters are lost on a
 * restart, which only ever makes the limits more lenient.
 */
export class FixedWindowLimiter {
  private readonly windows = new Map<string, { startedAt: number; count: number }>();
  private lastSweep = 0;

  constructor(
    private readonly clock: Clock,
    private readonly windowMs: number,
  ) {}

  /** Counts one hit for `key`; a hit over the limit is refused and not counted. */
  hit(key: string, limit: number): LimitResult {
    const now = this.clock.now().getTime();
    this.sweep(now);
    let window = this.windows.get(key);
    if (!window || now - window.startedAt >= this.windowMs) {
      window = { startedAt: now, count: 0 };
      this.windows.set(key, window);
    }
    if (window.count >= limit) {
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((window.startedAt + this.windowMs - now) / 1000)) };
    }
    window.count += 1;
    return { allowed: true, retryAfterSeconds: 0 };
  }

  /** Whether `key` still has room, without counting a hit. */
  hasRoom(key: string, limit: number): boolean {
    const window = this.windows.get(key);
    return !window || this.clock.now().getTime() - window.startedAt >= this.windowMs || window.count < limit;
  }

  /** Drops finished windows now and then, so memory does not grow with every client ever seen. */
  private sweep(now: number): void {
    if (now - this.lastSweep < this.windowMs) return;
    this.lastSweep = now;
    for (const [key, window] of this.windows) {
      if (now - window.startedAt >= this.windowMs) this.windows.delete(key);
    }
  }
}
