import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import type { Request, Response } from 'express';
import { buildErrorResponse } from '../errors/build-error-response';
import { resolveRequestId } from '../logging/request-id';

/**
 * Last line of defence for every error thrown while handling an HTTP request.
 *
 * - The error becomes the public format (see buildErrorResponse) with the request id that is
 *   also in the X-Request-Id header.
 * - Unexpected errors (anything that is not an HttpException) are logged with a sanitized
 *   message and their stack frames; the client only sees INTERNAL_ERROR.
 * - Requests rejected before routing (for example by the body parser) never reach the pino-http
 *   middleware, so they are logged here; all other requests are logged by pino-http.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  constructor(private readonly httpAdapterHost: HttpAdapterHost) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp();
    const request = context.getRequest<Request>();
    const response = context.getResponse<Response>();

    // requestIdMiddleware runs first, so request.id is normally set. The fallback creates an id
    // and writes the same value into the header, so header and body can never disagree.
    const requestId =
      typeof request.id === 'string' ? request.id : resolveRequestId(request, response);
    const body = buildErrorResponse(exception, requestId, new Date());

    if (!(exception instanceof HttpException)) {
      this.logger.error({ err: exception, requestId }, 'Unhandled error while processing request');
    }

    // pino-http attaches `log` to the request; without it no request line would be written.
    if (!('log' in request)) {
      const entry = { req: request, statusCode: body.statusCode, code: body.code };
      const message = 'Request rejected before routing';
      if (body.statusCode >= 500) {
        this.logger.error(entry, message);
      } else {
        this.logger.warn(entry, message);
      }
    }

    this.httpAdapterHost.httpAdapter.reply(response, body, body.statusCode);
  }
}
