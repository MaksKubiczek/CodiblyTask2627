import type {
  ApiErrorBody,
  Charger,
  ChargingWindowResponse,
  CreateReservationRequest,
  EnergyMixResponse,
  ForecastResponse,
  OccupancyResponse,
  Reservation,
} from './types';
import { getClientId } from './client-id';

/** Backend origin. Empty in development: Vite proxies /api to the local backend. */
const API_URL = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '');

/** An error answered by the API (with its stable code), or a network failure (code NETWORK_ERROR). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function isErrorBody(body: unknown): body is ApiErrorBody {
  return typeof body === 'object' && body !== null && 'code' in body && 'message' in body;
}

async function request<T>(path: string, init: Omit<RequestInit, 'headers'> = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/api${path}`, {
      ...init,
      headers: {
        'X-Client-Id': getClientId(),
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'The server could not be reached.');
  }

  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    if (isErrorBody(body)) throw new ApiError(response.status, body.code, body.message, body.details);
    throw new ApiError(response.status, 'UNKNOWN_ERROR', `Request failed with status ${response.status}.`);
  }
  return body as T;
}

export const api = {
  getEnergyMix: () => request<EnergyMixResponse>('/energy/mix'),
  getForecast: () => request<ForecastResponse>('/energy/forecast'),
  getChargingWindow: (hours: number) => request<ChargingWindowResponse>(`/energy/charging-window?hours=${hours}`),

  getChargers: () => request<Charger[]>('/chargers'),
  getOccupancy: (chargerId: string, from: Date, to: Date) =>
    request<OccupancyResponse>(
      `/chargers/${chargerId}/occupancy?${new URLSearchParams({ from: from.toISOString(), to: to.toISOString() })}`,
    ),

  getMyReservations: () => request<Reservation[]>('/reservations'),
  createReservation: (body: CreateReservationRequest) =>
    request<Reservation>('/reservations', { method: 'POST', body: JSON.stringify(body) }),
  cancelReservation: (id: string) => request<Reservation>(`/reservations/${id}`, { method: 'DELETE' }),
};
