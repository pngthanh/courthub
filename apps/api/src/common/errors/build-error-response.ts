import { HttpException, HttpStatus } from '@nestjs/common';
import { AppException } from './app.exception';
import { defaultErrorCodeForStatus, ErrorCode } from './error-code';

export interface ErrorResponseBody {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
  requestId: string;
  timestamp: string;
}

const INTERNAL_ERROR_MESSAGE = 'An unexpected error occurred';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/**
 * Errors from Express' body parser are http-errors objects with a `type`. Nest normally wraps
 * them in an HttpException (keeping the original as `cause`); their raw messages describe parser
 * internals, so the known ones are replaced with a fixed sentence.
 */
function bodyParserMessage(error: unknown): string | undefined {
  if (!isRecord(error)) {
    return undefined;
  }
  switch (error.type) {
    case 'entity.parse.failed':
      return 'Malformed JSON in request body';
    case 'entity.too.large':
      return 'Request body is too large';
    default:
      return undefined;
  }
}

/** An http-errors object that reached the filter without being wrapped by Nest. */
function clientHttpErrorStatus(error: unknown): number | undefined {
  if (!isRecord(error)) {
    return undefined;
  }
  const status = error.status ?? error.statusCode;
  return typeof status === 'number' && status >= 400 && status < 500 ? status : undefined;
}

function describeHttpException(exception: HttpException): { message: string; details?: unknown } {
  const response = exception.getResponse();
  if (typeof response === 'string') {
    return { message: response };
  }
  if ('message' in response) {
    const { message } = response;
    // Nest's built-in pipes report several messages as an array.
    if (Array.isArray(message)) {
      return { message: exception.message, details: message };
    }
    if (typeof message === 'string') {
      return { message };
    }
  }
  return { message: exception.message };
}

/**
 * Converts anything thrown while handling a request into the public error format.
 *
 * Rules:
 * - AppException keeps its own code, message and details.
 * - Other HttpExceptions get a generic code derived from the status.
 * - Body parser errors keep their 4xx status with a fixed, safe message.
 * - Any other client error object (4xx) keeps its status with a generic message.
 * - Everything else becomes 500 INTERNAL_ERROR without any internal detail, so stack traces,
 *   SQL and file paths never reach the client. The filter logs the original error instead.
 */
export function buildErrorResponse(
  exception: unknown,
  requestId: string,
  now: Date,
): ErrorResponseBody {
  const meta = { requestId, timestamp: now.toISOString() };

  if (exception instanceof AppException) {
    return {
      statusCode: exception.getStatus(),
      code: exception.code,
      message: exception.message,
      ...(exception.details !== undefined && { details: exception.details }),
      ...meta,
    };
  }

  if (exception instanceof HttpException) {
    const statusCode = exception.getStatus();
    const described = describeHttpException(exception);
    const message = bodyParserMessage(exception.cause) ?? described.message;
    const { details } = described;
    return {
      statusCode,
      code: defaultErrorCodeForStatus(statusCode),
      message,
      ...(details !== undefined && { details }),
      ...meta,
    };
  }

  const clientStatus = clientHttpErrorStatus(exception);
  if (clientStatus !== undefined) {
    return {
      statusCode: clientStatus,
      code: defaultErrorCodeForStatus(clientStatus),
      message: bodyParserMessage(exception) ?? 'The request could not be processed',
      ...meta,
    };
  }

  return {
    statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
    code: ErrorCode.InternalError,
    message: INTERNAL_ERROR_MESSAGE,
    ...meta,
  };
}
