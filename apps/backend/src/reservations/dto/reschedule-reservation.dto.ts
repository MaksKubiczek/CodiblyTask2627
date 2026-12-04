import { IsDefined, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { IsIsoDateTime } from '../../common/iso-date-time.js';
import { MAX_RESERVATION_HOURS, MIN_RESERVATION_HOURS } from '../domain/reservation-rules.js';

/** New time (and optionally another charger) for an upcoming reservation. */
export class RescheduleReservationDto {
  /** Another charger; the current one when omitted. */
  @IsOptional()
  @IsUUID('all', { message: 'chargerId must be a UUID' })
  chargerId?: string;

  @IsDefined({ message: 'startsAt is required' })
  @IsIsoDateTime()
  startsAt: string;

  // class-validator runs decorators bottom-up: type check first, then range.
  @IsDefined({ message: 'hours is required' })
  @Max(MAX_RESERVATION_HOURS, { message: `hours must be at most ${MAX_RESERVATION_HOURS}` })
  @Min(MIN_RESERVATION_HOURS, { message: `hours must be at least ${MIN_RESERVATION_HOURS}` })
  @IsInt({ message: 'hours must be a whole number' })
  hours: number;
}
