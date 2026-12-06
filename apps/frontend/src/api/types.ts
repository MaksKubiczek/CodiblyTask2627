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

/** Clean-energy share of a chosen charging window, e.g. the slot being booked. */
export interface WindowShareResponse extends DataFreshness {
  startsAt: string;
  endsAt: string;
  hours: number;
  /** Average clean share (%) over the part of the window the forecast covers; null beyond the forecast. */
  cleanShare: number | null;
  coverage: { intervals: number; expectedIntervals: number; complete: boolean };
  slots: Slot[];
  /** The cleanest window of the same length in the next 48 hours, for comparison. */
  cleanest: { start: string; end: string; cleanShare: number } | null;
}

export interface ForecastResponse extends DataFreshness {
  timezone: string;
  intervals: Slot[];
}

export type ConnectorType = 'CCS' | 'TYPE2' | 'CHADEMO';

export type ChargerStatus = 'AVAILABLE' | 'OUT_OF_SERVICE';

/** A charging point ("stanowisko") of a station: the unit that is booked. */
export interface ChargingPoint {
  id: string;
  /** e.g. "LDN-01-2" */
  code: string;
  /** Position at the station, shown as "Point 2". */
  number: number;
  powerKw: number;
  connectorType: ConnectorType;
  /** OUT_OF_SERVICE points are listed but cannot be booked. */
  status: ChargerStatus;
}

/** A charging site with its points. */
export interface Station {
  id: string;
  /** e.g. "LDN-01" */
  code: string;
  name: string;
  address: string;
  city: string;
  latitude: number;
  longitude: number;
  /** Ordered by number. */
  chargers: ChargingPoint[];
}

/** A charging point with the data of its station. */
export interface Charger extends ChargingPoint {
  stationId: string;
  stationCode: string;
  name: string;
  address: string;
  city: string;
  latitude: number;
  longitude: number;
}

export interface AvailabilityResponse {
  startsAt: string;
  endsAt: string;
  chargers: {
    chargerId: string;
    code: string;
    stationId: string;
    number: number;
    available: boolean;
    reason: 'RESERVED' | 'OUT_OF_SERVICE' | null;
  }[];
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
  /** The booked charging point with the name and city of its station. */
  charger: { id: string; code: string; number: number; stationCode: string; name: string; city: string };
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
  /** Language of the emails about this reservation: the app's language at booking time. */
  language?: 'en' | 'pl';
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
