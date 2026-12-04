/**
 * Response shapes of the backend REST API. They mirror the backend's
 * *.types.ts files; dates are ISO 8601 strings.
 */

export interface DataFreshness {
  dataFetchedAt: string;
  /** True when the backend could not reach the Carbon Intensity API and serves older data. */
  stale: boolean;
}

export interface DailyMix {
  /** UK calendar date, e.g. "2026-12-04". */
  date: string;
  /** Average share (%) per fuel. */
  mix: Record<string, number>;
  cleanShare: number | null;
  coverage: { intervals: number; expectedIntervals: number; complete: boolean };
}

export interface EnergyMixResponse extends DataFreshness {
  timezone: string;
  cleanFuels: string[];
  days: DailyMix[];
  cleanestDate: string | null;
}

export interface Slot {
  from: string;
  to: string;
  cleanShare: number;
}

export interface ChargingWindowResponse extends DataFreshness {
  hours: number;
  /** The UK day the search was limited to, or null for the next 48 hours. */
  date: string | null;
  start: string;
  end: string;
  cleanShare: number;
  slots: Slot[];
  searchRange: { from: string; to: string };
}

export interface ForecastResponse extends DataFreshness {
  timezone: string;
  intervals: Slot[];
}

export type ConnectorType = 'CCS' | 'TYPE2' | 'CHADEMO';

export interface Charger {
  id: string;
  code: string;
  name: string;
  address: string;
  city: string;
  latitude: number;
  longitude: number;
  powerKw: number;
  connectorType: ConnectorType;
  /** OUT_OF_SERVICE chargers are listed but cannot be booked. */
  status: 'AVAILABLE' | 'OUT_OF_SERVICE';
}

export interface AvailabilityResponse {
  startsAt: string;
  endsAt: string;
  chargers: { chargerId: string; code: string; available: boolean; reason: 'RESERVED' | 'OUT_OF_SERVICE' | null }[];
}

export interface TimeRange {
  startsAt: string;
  endsAt: string;
}

export interface OccupancyResponse {
  chargerId: string;
  from: string;
  to: string;
  reserved: TimeRange[];
}

export type ReservationStatus = 'ACTIVE' | 'CANCELLED';
export type ReservationState = 'UPCOMING' | 'ONGOING' | 'COMPLETED' | 'CANCELLED';

export interface Reservation {
  id: string;
  charger: { id: string; code: string; name: string; city: string };
  startsAt: string;
  endsAt: string;
  hours: number;
  status: ReservationStatus;
  state: ReservationState;
  createdAt: string;
  cancelledAt: string | null;
  /** Where notifications go; given at booking time. */
  contact: { email: string | null; phone: string | null };
}

export interface CreateReservationRequest {
  chargerId: string;
  startsAt: string;
  hours: number;
  contactEmail?: string;
  /** International format, e.g. +447700900123. */
  contactPhone?: string;
}

/** A new time (and optionally another charger) for an upcoming reservation. */
export interface RescheduleReservationRequest {
  chargerId?: string;
  startsAt: string;
  hours: number;
}

/** Error body returned by every endpoint. */
export interface ApiErrorBody {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
  requestId?: string;
}
