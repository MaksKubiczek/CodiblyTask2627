import { applyDecorators } from '@nestjs/common';
import { IsISO8601, Matches } from 'class-validator';

/** ISO 8601 date-time with an explicit offset; "2026-12-04T10:00" alone would be ambiguous. */
const DATE_TIME_WITH_OFFSET = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

export function IsIsoDateTime(): PropertyDecorator {
  return applyDecorators(
    Matches(DATE_TIME_WITH_OFFSET, {
      message: ({ property }) => `${property} must be an ISO 8601 date-time with a time zone, e.g. 2026-12-04T10:00:00Z`,
    }),
    IsISO8601({ strict: true }, { message: ({ property }) => `${property} is not a valid date` }),
  );
}
