import type { ReservationState, ReservationStatus } from './domain/reservation-rules.js';

export interface ReservationDto {
  id: string;
  /** The booked charging point (`code` e.g. "LDN-01-2", `number` 2) with the name and city of its station. */
  charger: { id: string; code: string; number: number; stationCode: string; name: string; city: string };
  startsAt: string;
  endsAt: string;
  hours: number;
  status: ReservationStatus;
  /** Derived from status and the current time: UPCOMING, ONGOING, COMPLETED or CANCELLED. */
  state: ReservationState;
  createdAt: string;
  cancelledAt: string | null;
  /** Contact given for notifications; only ever returned to the owner. */
  contact: { email: string | null; phone: string | null };
}
