import { createParamDecorator, HttpStatus, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { apiError } from '../api-error.js';

export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';
/** Set on a response that repeats the result of an earlier request with the same key. */
export const IDEMPOTENT_REPLAYED_HEADER = 'Idempotent-Replayed';
const VALID_KEY = /^[\w-]{8,64}$/;

/**
 * Optional Idempotency-Key header (8-64 letters, digits, "-" or "_"; a UUID
 * fits). Clients send the same key when they repeat a request, e.g. after a
 * double click or a timeout, so the operation happens at most once.
 */
export const IdempotencyKey = createParamDecorator((_: unknown, ctx: ExecutionContext): string | undefined => {
  const value = ctx.switchToHttp().getRequest<Request>().header(IDEMPOTENCY_KEY_HEADER);
  if (value === undefined) return undefined;
  if (!VALID_KEY.test(value)) {
    throw apiError(
      HttpStatus.BAD_REQUEST,
      'INVALID_IDEMPOTENCY_KEY',
      `The ${IDEMPOTENCY_KEY_HEADER} header must be 8-64 characters: letters, digits, "-" or "_" (e.g. a UUID).`,
    );
  }
  return value;
});
