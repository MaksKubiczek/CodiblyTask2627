import { HttpStatus, ParseUUIDPipe } from '@nestjs/common';
import { apiError } from './api-error.js';

/** Validates a UUID route parameter, answering in the common error format. */
export function uuidParam(name: string): ParseUUIDPipe {
  return new ParseUUIDPipe({
    exceptionFactory: () =>
      apiError(HttpStatus.BAD_REQUEST, 'VALIDATION_FAILED', `${name} must be a UUID`, [
        { field: name, messages: [`${name} must be a UUID`] },
      ]),
  });
}
