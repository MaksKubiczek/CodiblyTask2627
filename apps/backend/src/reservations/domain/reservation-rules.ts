/**
 * Business rules of a reservation, as pure functions.
 *
 * Overlap between reservations is NOT checked here: it is enforced by an
 * exclusion constraint in the database, which is the only place that is
 * correct under concurrent requests (see the init migration).
 */

export const MIN_RESERVATION_HOURS = 1;
export const MAX_RESERVATION_HOURS = 6;
/**
 * Reservations start on a half hour (10:00, 10:30, ...), the same grid as the half-hourly
 * carbon intensity forecast, so the clean share of a reservation is exact (no partial intervals)
 * and the cleanest charging window can always be booked as it is.
 */
export const START_GRANULARITY_MINUTES = 30;
/** How far ahead a reservation can be made. */
export const MAX_DAYS_AHEAD = 30;
/**
 * Default number of reservations one client may hold at a time (upcoming or ongoing; MAX_ACTIVE_RESERVATIONS
 * overrides it). Without accounts a client is only an id it sends itself, so this mostly stops a careless or
 * scripted client from blocking many points at once; the rate limit per IP address does the rest.
 */
export const DEFAULT_MAX_ACTIVE_RESERVATIONS = 5;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

export type ReservationStatus = 'ACTIVE' | 'CANCELLED';
export type ReservationState = 'UPCOMING' | 'ONGOING' | 'COMPLETED' | 'CANCELLED';

export interface RuleViolation {
  code:
    | 'START_IN_PAST'
    | 'START_NOT_ALIGNED'
    | 'TOO_FAR_AHEAD'
    | 'INVALID_DURATION'
    | 'RESERVATION_ENDED'
    | 'RESERVATION_NOT_EDITABLE';
  message: string;
}

export function reservationEnd(startsAt: Date, hours: number): Date {
  return new Date(startsAt.getTime() + hours * HOUR_MS);
}

/** Checks a new reservation request; returns the first violated rule or null. */
export function checkNewReservation(startsAt: Date, hours: number, now: Date): RuleViolation | null {
  if (!Number.isInteger(hours) || hours < MIN_RESERVATION_HOURS || hours > MAX_RESERVATION_HOURS) {
    return {
      code: 'INVALID_DURATION',
      message: `A reservation lasts from ${MIN_RESERVATION_HOURS} to ${MAX_RESERVATION_HOURS} full hours.`,
    };
  }
  if (startsAt.getTime() < now.getTime()) {
    return { code: 'START_IN_PAST', message: 'A reservation cannot start in the past.' };
  }
  if (startsAt.getTime() % (START_GRANULARITY_MINUTES * 60 * 1000) !== 0) {
    return {
      code: 'START_NOT_ALIGNED',
      message: `A reservation must start on a ${START_GRANULARITY_MINUTES}-minute boundary (e.g. 10:00, 10:30).`,
    };
  }
  if (startsAt.getTime() - now.getTime() > MAX_DAYS_AHEAD * DAY_MS) {
    return { code: 'TOO_FAR_AHEAD', message: `Reservations can be made at most ${MAX_DAYS_AHEAD} days ahead.` };
  }
  return null;
}

/** Lifecycle state shown to the user, derived from status and the current time. */
export function reservationState(
  reservation: { status: ReservationStatus; startsAt: Date; endsAt: Date },
  now: Date,
): ReservationState {
  if (reservation.status === 'CANCELLED') return 'CANCELLED';
  if (now.getTime() >= reservation.endsAt.getTime()) return 'COMPLETED';
  if (now.getTime() >= reservation.startsAt.getTime()) return 'ONGOING';
  return 'UPCOMING';
}

/**
 * Whether a reservation may be cancelled. Upcoming and ongoing ones can
 * (an ongoing one frees the charger early); a finished one cannot.
 * Cancelling an already cancelled reservation is allowed (idempotent).
 */
export function checkCancellation(
  reservation: { status: ReservationStatus; startsAt: Date; endsAt: Date },
  now: Date,
): RuleViolation | null {
  if (reservationState(reservation, now) === 'COMPLETED') {
    return { code: 'RESERVATION_ENDED', message: 'A reservation that has already ended cannot be cancelled.' };
  }
  return null;
}

/**
 * Whether a reservation may be moved to another time or charger: only before it
 * starts. An ongoing one can be cancelled (to free the charger), not moved.
 */
export function checkReschedule(
  reservation: { status: ReservationStatus; startsAt: Date; endsAt: Date },
  now: Date,
): RuleViolation | null {
  if (reservationState(reservation, now) !== 'UPCOMING') {
    return { code: 'RESERVATION_NOT_EDITABLE', message: 'Only upcoming reservations can be changed.' };
  }
  return null;
}
