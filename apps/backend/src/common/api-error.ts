import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Error body returned by the API. `code` is a stable machine-readable value,
 * so clients (web, mobile) can show translated messages; `message` is a
 * human-readable English fallback.
 */
export interface ApiErrorBody {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
  /** Id of the request (also in the X-Request-Id header), added by the exception filter. */
  requestId?: string;
}

export function apiError(status: HttpStatus, code: string, message: string, details?: unknown): HttpException {
  const body: ApiErrorBody = { statusCode: status, code, message, ...(details === undefined ? {} : { details }) };
  return new HttpException(body, status);
}
