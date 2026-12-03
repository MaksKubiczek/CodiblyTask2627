import { Type } from 'class-transformer';
import { IsDefined, IsInt, Max, Min } from 'class-validator';
import { MAX_CHARGING_HOURS, MIN_CHARGING_HOURS } from '../domain/charging-window.js';

export class ChargingWindowQuery {
  /** Charging duration in full hours (1-6). */
  // class-validator runs decorators bottom-up: type check first, then range.
  @Type(() => Number)
  @IsDefined({ message: 'hours is required' })
  @Max(MAX_CHARGING_HOURS, { message: `hours must be at most ${MAX_CHARGING_HOURS}` })
  @Min(MIN_CHARGING_HOURS, { message: `hours must be at least ${MIN_CHARGING_HOURS}` })
  @IsInt({ message: 'hours must be a whole number' })
  hours: number;
}
