import { IsDefined, IsInt, IsUUID, Max, Min } from 'class-validator';
import { IsIsoDateTime } from '../../common/iso-date-time.js';
import { ContactEmail, ContactPhone } from './contact.js';
import { MAX_RESERVATION_HOURS, MIN_RESERVATION_HOURS } from '../domain/reservation-rules.js';

export class CreateReservationDto {
  @IsDefined({ message: 'chargerId is required' })
  @IsUUID('all', { message: 'chargerId must be a UUID' })
  chargerId: string;

  /** Start time with a time zone, on a 30-minute boundary, not in the past. */
  @IsDefined({ message: 'startsAt is required' })
  @IsIsoDateTime()
  startsAt: string;

  /** Duration in full hours (1-6). The end time is derived, so it is always a whole number of hours. */
  // class-validator runs decorators bottom-up: type check first, then range.
  @IsDefined({ message: 'hours is required' })
  @Max(MAX_RESERVATION_HOURS, { message: `hours must be at most ${MAX_RESERVATION_HOURS}` })
  @Min(MIN_RESERVATION_HOURS, { message: `hours must be at least ${MIN_RESERVATION_HOURS}` })
  @IsInt({ message: 'hours must be a whole number' })
  hours: number;

  /** Optional: where to send the confirmation. */
  @ContactEmail()
  contactEmail?: string;

  /** Optional: for SMS notifications (international format). */
  @ContactPhone()
  contactPhone?: string;
}
