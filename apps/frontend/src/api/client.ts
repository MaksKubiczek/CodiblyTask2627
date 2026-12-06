import type {
  ApiErrorBody,
  AvailabilityResponse,
  ChargingWindowResponse,
  CreateReservationRequest,
  EnergyMixResponse,
  ForecastResponse,
  OccupancyResponse,
  RescheduleReservationRequest,
  Reservation,
  Station,
  WindowShareResponse,
} from './types';
import { getClientId } from './client-id';

/** Backend origin. Empty in development: Vite proxies /api to the local backend. */
const API_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');
/**
 * A request that takes longer is aborted. Generous on purpose: the free hosting plan puts the
 * backend to sleep after 15 idle minutes and waking it up takes up to about a minute.
 */
export const REQUEST_TIMEOUT_MS = 60_000;
/** Statuses worth one more try: the server or a proxy in front of it was briefly unavailable. */
const RETRYABLE_STATUSES = new Set([502, 503, 504]);
const RETRY_DELAY_MS = 600;

/**
 * An error answered by the API (with its stable code), or a client-side
 * failure: NETWORK_ERROR (server unreachable) or TIMEOUT.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  /** Id of the failed request (X-Request-Id), to find it in the server logs. */
  readonly requestId?: string;

  constructor(status: number, code: string, message: string, details?: unknown, requestId?: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
  }
}

function isErrorBody(body: unknown): body is ApiErrorBody {
  return typeof body === 'object' && body !== null && 'code' in body && 'message' in body;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  /** Sent as Idempotency-Key: repeating the request with the same key has no further effect. */
  idempotencyKey?: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The single place where the app talks HTTP. Every request gets the client id
 * and a timeout. Idempotent requests (GET, and DELETE: cancelling twice is
 * harmless) are retried once on a network error or a 502/503/504. POST and
 * PATCH are never retried automatically; a POST carries an idempotency key, so
 * the user can safely repeat it.
 */
async function request<T>(path: string, { method = 'GET', body, idempotencyKey }: RequestOptions = {}): Promise<T> {
  const attempts = method === 'GET' || method === 'DELETE' ? 2 : 1;
  for (let attempt = 1; ; attempt++) {
    try {
      return await send<T>(path, method, body, idempotencyKey);
    } catch (error) {
      const retryable =
        error instanceof ApiError && (error.code === 'NETWORK_ERROR' || RETRYABLE_STATUSES.has(error.status));
      if (!retryable || attempt >= attempts) throw error;
      await sleep(RETRY_DELAY_MS);
    }
  }
}

async function send<T>(path: string, method: string, body: unknown, idempotencyKey?: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/api${path}`, {
      method,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      headers: {
        'X-Client-Id': getClientId(),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
      },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new ApiError(0, 'TIMEOUT', 'The server did not answer in time.');
    }
    throw new ApiError(0, 'NETWORK_ERROR', 'The server could not be reached.');
  }

  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const requestId = response.headers.get('X-Request-Id') ?? undefined;
    if (isErrorBody(data)) throw new ApiError(response.status, data.code, data.message, data.details, requestId);
    throw new ApiError(response.status, 'UNKNOWN_ERROR', `Request failed with status ${response.status}.`, undefined, requestId);
  }
  return data as T;
}

const query = (params: Record<string, string | number | undefined>) =>
  new URLSearchParams(
    Object.entries(params).flatMap(([key, value]) => (value === undefined ? [] : [[key, String(value)]])),
  ).toString();

export const api = {
  getEnergyMix: () => request<EnergyMixResponse>('/energy/mix'),
  getForecast: () => request<ForecastResponse>('/energy/forecast'),
  /** Without `date` the next 48 hours are searched; with it, one UK day. */
  getChargingWindow: (hours: number, date?: string) =>
    request<ChargingWindowResponse>(`/energy/charging-window?${query({ hours, date })}`),
  /** Clean share of the window [startsAt, startsAt + hours) and the cleanest one for comparison. */
  getWindowShare: (startsAt: string, hours: number) =>
    request<WindowShareResponse>(`/energy/window-share?${query({ startsAt, hours })}`),

  /** Charging stations with their points (the bookable units). */
  getStations: () => request<Station[]>('/stations'),
  getOccupancy: (chargerId: string, from: Date, to: Date) =>
    request<OccupancyResponse>(`/chargers/${chargerId}/occupancy?${query({ from: from.toISOString(), to: to.toISOString() })}`),
  getAvailability: (startsAt: string, hours: number) =>
    request<AvailabilityResponse>(`/chargers/availability?${query({ startsAt, hours })}`),

  getMyReservations: () => request<Reservation[]>('/reservations'),
  createReservation: (body: CreateReservationRequest, idempotencyKey?: string) =>
    request<Reservation>('/reservations', { method: 'POST', body, idempotencyKey }),
  rescheduleReservation: (id: string, body: RescheduleReservationRequest) =>
    request<Reservation>(`/reservations/${id}`, { method: 'PATCH', body }),
  cancelReservation: (id: string) => request<Reservation>(`/reservations/${id}`, { method: 'DELETE' }),
};
