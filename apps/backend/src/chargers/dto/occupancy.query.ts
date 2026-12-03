import { IsOptional } from 'class-validator';
import { IsIsoDateTime } from '../../common/iso-date-time.js';

export class OccupancyQuery {
  /** Start of the range, default: now. */
  @IsOptional()
  @IsIsoDateTime()
  from?: string;

  /** End of the range, default: `from` + 7 days; at most 31 days after `from`. */
  @IsOptional()
  @IsIsoDateTime()
  to?: string;
}
