import { HttpStatus, ValidationPipe, type ValidationError } from '@nestjs/common';
import { apiError } from './api-error.js';

function flatten(errors: ValidationError[], parent = ''): { field: string; messages: string[] }[] {
  return errors.flatMap((error) => {
    const field = parent ? `${parent}.${error.property}` : error.property;
    const own = error.constraints ? [{ field, messages: Object.values(error.constraints) }] : [];
    return [...own, ...flatten(error.children ?? [], field)];
  });
}

/** Global request validation: unknown fields rejected, errors in the common API error format. */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    // One clear message per field (e.g. "hours is required"), not every failed rule.
    stopAtFirstError: true,
    exceptionFactory: (errors) => {
      const details = flatten(errors);
      return apiError(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_FAILED',
        details.flatMap((d) => d.messages).join('; ') || 'Invalid request',
        details,
      );
    },
  });
}
