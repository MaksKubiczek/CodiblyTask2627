import { Type } from 'class-transformer';
import { IsDefined, IsInt, Max, Min } from 'class-validator';
import { IsIsoDateTime } from '../../common/iso-date-time.js';
import { MAX_RESERVATION_HOURS, MIN_RESERVATION_HOURS } from '../../reservations/domain/reservation-rules.js';

export class AvailabilityQuery {
  @IsDefined({ message: 'startsAt is required' })
  @IsIsoDateTime()
  startsAt: string;

  // class-validator runs decorators bottom-up: type check first, then range.
  @Type(() => Number)
  @IsDefined({ message: 'hours is required' })
  @Max(MAX_RESERVATION_HOURS, { message: `hours must be at most ${MAX_RESERVATION_HOURS}` })
  @Min(MIN_RESERVATION_HOURS, { message: `hours must be at least ${MIN_RESERVATION_HOURS}` })
  @IsInt({ message: 'hours must be a whole number' })
  hours: number;
}
