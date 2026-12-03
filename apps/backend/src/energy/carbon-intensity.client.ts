import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../config/env.validation.js';
import type { FuelMix, GenerationInterval } from './domain/generation.js';

export class UpstreamUnavailableError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'UpstreamUnavailableError';
  }
}

interface RawGenerationResponse {
  data?: unknown;
}

const REQUEST_TIMEOUT_MS = 8_000;
const MAX_ATTEMPTS = 2;

/**
 * Thin HTTP client for the GB Carbon Intensity API
 * (https://carbonintensity.github.io/api-definitions/#get-generation-from-to).
 *
 * Only responsible for transport and turning the payload into domain
 * intervals; malformed entries are skipped rather than failing the request.
 */
@Injectable()
export class CarbonIntensityClient {
  private readonly logger = new Logger(CarbonIntensityClient.name);
  private readonly baseUrl: string;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    this.baseUrl = config.get('CARBON_INTENSITY_API_URL', { infer: true });
  }

  /** Half-hour generation mix intervals between `from` and `to`. */
  async getGeneration(from: Date, to: Date): Promise<GenerationInterval[]> {
    const url = `${this.baseUrl}/generation/${toApiTime(from)}/${toApiTime(to)}`;
    const body = await this.fetchJson(url);
    return parseGeneration(body);
  }

  private async fetchJson(url: string): Promise<RawGenerationResponse> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        const response = await fetch(url, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (response.ok) {
          return (await response.json()) as RawGenerationResponse;
        }
        lastError = new Error(`HTTP ${response.status}`);
        // Client errors will not fix themselves on retry.
        if (response.status < 500) break;
      } catch (error) {
        lastError = error;
      }
      this.logger.warn(`Carbon Intensity API attempt ${attempt}/${MAX_ATTEMPTS} failed: ${describe(lastError)}`);
    }
    throw new UpstreamUnavailableError(`Carbon Intensity API unavailable: ${describe(lastError)}`, {
      cause: lastError,
    });
  }
}

/** The API expects ISO 8601 without seconds, e.g. 2026-12-03T00:00Z. */
export function toApiTime(instant: Date): string {
  return `${instant.toISOString().slice(0, 16)}Z`;
}

export function parseGeneration(body: RawGenerationResponse): GenerationInterval[] {
  if (!Array.isArray(body.data)) {
    throw new UpstreamUnavailableError('Unexpected Carbon Intensity API response: missing data array');
  }

  const intervals: GenerationInterval[] = [];
  for (const entry of body.data as unknown[]) {
    const interval = parseInterval(entry);
    if (interval) intervals.push(interval);
  }
  return intervals;
}

function parseInterval(entry: unknown): GenerationInterval | null {
  if (typeof entry !== 'object' || entry === null) return null;
  const { from, to, generationmix } = entry as Record<string, unknown>;
  if (typeof from !== 'string' || typeof to !== 'string' || !Array.isArray(generationmix)) return null;

  const fromDate = new Date(from);
  const toDate = new Date(to);
  if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) return null;

  const mix: FuelMix = {};
  for (const item of generationmix as unknown[]) {
    const { fuel, perc } = (item ?? {}) as Record<string, unknown>;
    if (typeof fuel === 'string' && typeof perc === 'number' && Number.isFinite(perc)) {
      mix[fuel] = perc;
    }
  }
  if (Object.keys(mix).length === 0) return null;

  return { from: fromDate, to: toDate, mix };
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
