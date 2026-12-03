import { Type } from 'class-transformer';
import { IsDefined, IsInt, Max, Min } from 'class-validator';
import { MAX_CHARGING_HOURS, MIN_CHARGING_HOURS } from '../domain/charging-window.js';

export class ChargingWindowQuery {
  /** Charging duration in full hours (1-6). */
  @Type(() => Number)
  @IsDefined({ message: 'hours is required' })
  @IsInt({ message: 'hours must be a whole number' })
  @Min(MIN_CHARGING_HOURS, { message: `hours must be at least ${MIN_CHARGING_HOURS}` })
  @Max(MAX_CHARGING_HOURS, { message: `hours must be at most ${MAX_CHARGING_HOURS}` })
  hours: number;
}
