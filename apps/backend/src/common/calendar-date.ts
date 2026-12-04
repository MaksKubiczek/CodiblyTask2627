import { applyDecorators } from '@nestjs/common';
import { IsISO8601, Matches } from 'class-validator';

/** A calendar date "YYYY-MM-DD" that really exists (2026-02-30 is rejected). */
export function IsCalendarDate(): PropertyDecorator {
  return applyDecorators(
    Matches(/^\d{4}-\d{2}-\d{2}$/, {
      message: ({ property }) => `${property} must be a calendar date in the format YYYY-MM-DD, e.g. 2026-12-04`,
    }),
    IsISO8601({ strict: true }, { message: ({ property }) => `${property} is not a valid date` }),
  );
}
