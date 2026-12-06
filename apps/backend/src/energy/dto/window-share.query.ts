import { Type } from 'class-transformer';
import { IsDefined, IsInt, Max, Min } from 'class-validator';
import { IsIsoDateTime } from '../../common/iso-date-time.js';
import { MAX_CHARGING_HOURS, MIN_CHARGING_HOURS } from '../domain/charging-window.js';

export class WindowShareQuery {
  /** Start of the window with a time zone, on a half hour, e.g. 2026-12-06T10:30:00Z. */
  @IsDefined({ message: 'startsAt is required' })
  @IsIsoDateTime()
  startsAt: string;

  /** Duration in full hours (1-6). */
  // class-validator runs decorators bottom-up: type check first, then range.
  @Type(() => Number)
  @IsDefined({ message: 'hours is required' })
  @Max(MAX_CHARGING_HOURS, { message: `hours must be at most ${MAX_CHARGING_HOURS}` })
  @Min(MIN_CHARGING_HOURS, { message: `hours must be at least ${MIN_CHARGING_HOURS}` })
  @IsInt({ message: 'hours must be a whole number' })
  hours: number;
}
