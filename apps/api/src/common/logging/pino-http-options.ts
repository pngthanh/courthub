import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Options } from 'pino-http';
import type { LogLevel } from '../../config/env.validation';
import { serializeError, serializeRequest, serializeResponse } from './log-serializers';
import { resolveRequestId } from './request-id';

export interface LoggingSettings {
  level: LogLevel;
  pretty: boolean;
}

/**
 * pino / pino-http settings, kept in a plain function so tests can build a real logger with them
 * and check what ends up in the output.
 *
 * - One JSON line per entry (pretty single-line output only when LOG_PRETTY=true).
 * - The request id assigned by requestIdMiddleware is reused, so the X-Request-Id header, every log
 *   line of the request and the error body always carry the same value.
 * - Serializers keep an allow-list of fields: method, path, query parameter names, status, and a
 *   sanitized error. Headers (Authorization, Cookie), query values and bodies are never logged.
 */
export function createPinoHttpOptions(settings: LoggingSettings): Options {
  return {
    level: settings.level,
    genReqId: (req: IncomingMessage, res: ServerResponse) =>
      typeof req.id === 'string' ? req.id : resolveRequestId(req, res),
    serializers: {
      req: serializeRequest,
      res: serializeResponse,
      err: serializeError,
    },
    customLogLevel: (_req: IncomingMessage, res: ServerResponse, error?: Error) => {
      if (error !== undefined || res.statusCode >= 500) return 'error';
      if (res.statusCode >= 400) return 'warn';
      return 'info';
    },
    transport: settings.pretty
      ? {
          target: 'pino-pretty',
          options: { singleLine: true, translateTime: 'SYS:HH:MM:ss.l', ignore: 'pid,hostname' },
        }
      : undefined,
  };
}
