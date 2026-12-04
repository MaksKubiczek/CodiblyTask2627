import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

export const REQUEST_ID_HEADER = 'X-Request-Id';
const VALID_REQUEST_ID = /^[\w-]{1,64}$/;

/** The id of the current request, as set by `requestIdMiddleware`. */
export function requestIdOf(request: Request): string | undefined {
  return (request as Request & { requestId?: string }).requestId;
}

/**
 * Gives every request an id: the caller's X-Request-Id when it is safe to log,
 * otherwise a new UUID. The id is echoed in the response header and in error
 * bodies, so a user-reported error can be found in the logs.
 */
export function requestIdMiddleware(request: Request, response: Response, next: NextFunction): void {
  const incoming = request.header(REQUEST_ID_HEADER);
  const id = incoming && VALID_REQUEST_ID.test(incoming) ? incoming : randomUUID();
  (request as Request & { requestId?: string }).requestId = id;
  response.setHeader(REQUEST_ID_HEADER, id);
  next();
}
