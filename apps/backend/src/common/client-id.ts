import { createParamDecorator, HttpStatus, type ExecutionContext } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { Request } from 'express';
import { apiError } from './api-error.js';

export const CLIENT_ID_HEADER = 'X-Client-Id';

/**
 * Anonymous identity of the caller: a UUID generated once by the client
 * (web: localStorage, mobile: device storage) and sent in the X-Client-Id header.
 * It scopes "my reservations" without user accounts; the task does not require
 * authentication, and it can later be swapped for a user id from a real auth layer.
 */
export const ClientId = createParamDecorator((_: unknown, ctx: ExecutionContext): string => {
  const value = ctx.switchToHttp().getRequest<Request>().header(CLIENT_ID_HEADER);
  if (!value || !isUUID(value)) {
    throw apiError(
      HttpStatus.BAD_REQUEST,
      'CLIENT_ID_REQUIRED',
      `The ${CLIENT_ID_HEADER} header with a UUID identifying the client is required.`,
    );
  }
  return value.toLowerCase();
});
