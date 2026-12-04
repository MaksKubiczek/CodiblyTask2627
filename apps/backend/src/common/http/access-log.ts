import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { requestIdOf } from './request-id.js';

const logger = new Logger('HTTP');

/** One log line per request: method, path, status, duration and request id. */
export function accessLogMiddleware(request: Request, response: Response, next: NextFunction): void {
  const started = performance.now();
  response.on('finish', () => {
    const line = `${request.method} ${request.originalUrl} ${response.statusCode} ${Math.round(performance.now() - started)}ms [${requestIdOf(request)}]`;
    if (response.statusCode >= 500) logger.error(line);
    else if (response.statusCode >= 400) logger.warn(line);
    else logger.log(line);
  });
  next();
}
