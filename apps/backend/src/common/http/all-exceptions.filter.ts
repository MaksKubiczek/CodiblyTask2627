import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { ApiErrorBody } from '../api-error.js';
import { requestIdOf } from './request-id.js';

/** Codes for errors that Nest or Express raise themselves (unknown route, bad JSON, ...). */
const CODE_BY_STATUS: Record<number, string> = {
  400: 'BAD_REQUEST',
  404: 'NOT_FOUND',
  405: 'METHOD_NOT_ALLOWED',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  429: 'TOO_MANY_REQUESTS',
};

function isApiErrorBody(body: unknown): body is ApiErrorBody {
  return typeof body === 'object' && body !== null && 'code' in body && 'message' in body;
}

/** Nest wraps body-parser errors in an HttpException; the original error is its cause. */
function isInvalidJson(exception: HttpException): boolean {
  return (exception.cause as { type?: unknown } | undefined)?.type === 'entity.parse.failed';
}

/**
 * Turns every error into the API's error format `{ statusCode, code, message,
 * details?, requestId }`, including errors the app does not raise itself.
 * Unexpected errors become a generic 500: the stack trace goes to the log
 * (with the request id), never to the client.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();
    const requestId = requestIdOf(request);

    const body = this.toBody(exception);
    if (body.statusCode >= 500) {
      this.logger.error(
        `${request.method} ${request.originalUrl} failed [${requestId}]`,
        exception instanceof Error ? exception.stack : String(exception),
      );
    }
    response.status(body.statusCode).json({ ...body, requestId });
  }

  private toBody(exception: unknown): ApiErrorBody {
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      if (isApiErrorBody(body)) return { ...body, statusCode: status };
      if (isInvalidJson(exception)) {
        return { statusCode: status, code: 'INVALID_JSON', message: 'The request body is not valid JSON.' };
      }
      return {
        statusCode: status,
        code: CODE_BY_STATUS[status] ?? (status >= 500 ? 'INTERNAL_ERROR' : 'HTTP_ERROR'),
        message: status >= 500 ? 'Something went wrong on our side.' : exception.message,
      };
    }
    return { statusCode: HttpStatus.INTERNAL_SERVER_ERROR, code: 'INTERNAL_ERROR', message: 'Something went wrong on our side.' };
  }
}
