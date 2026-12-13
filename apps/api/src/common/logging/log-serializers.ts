import type { IncomingMessage, ServerResponse } from 'node:http';
import { getPostgresErrorCode } from '../database/postgres-error';

/** Longest error message kept in a log line; longer messages are cut. */
const MAX_MESSAGE_LENGTH = 500;
const MAX_STACK_FRAMES = 10;
const MAX_QUERY_KEYS = 20;
const REDACTED = '[REDACTED]';

/**
 * Removes the usual shapes of secrets from free text before it is logged:
 * credentials inside URLs (`postgresql://user:pass@host`), `password=...` style pairs and bearer
 * tokens. It is a safety net for messages written by libraries; application code must still never
 * put secrets into error messages.
 */
export function sanitizeLogText(text: string): string {
  return text
    .replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+@/gi, `$1${REDACTED}@`)
    .replace(/\bBearer\s+[\w.~+/=-]+/gi, `Bearer ${REDACTED}`)
    .replace(
      /\b(password|passwd|pwd|secret|token|api[_-]?key|authorization|cookie)(\s*[=:]\s*)("[^"]*"|'[^']*'|[^\s&,;]+)/gi,
      `$1$2${REDACTED}`,
    )
    .slice(0, MAX_MESSAGE_LENGTH);
}

export interface SerializedError {
  type: string;
  message: string;
  /** Library or system code such as P2010 or ECONNREFUSED. */
  code?: string;
  /** PostgreSQL SQLSTATE when the error comes from the database. */
  sqlState?: string;
  /** Stack frames only: the first stack line repeats the (possibly sensitive) message. */
  stack?: string;
}

function stackFrames(stack: string | undefined): string | undefined {
  if (stack === undefined) {
    return undefined;
  }
  const frames = stack
    .split('\n')
    .filter((line) => /^\s+at\s/.test(line))
    .slice(0, MAX_STACK_FRAMES);
  return frames.length > 0 ? frames.join('\n') : undefined;
}

interface ErrorLike {
  name?: unknown;
  message: string;
  stack?: string;
  code?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Duck typing instead of `instanceof Error`, which fails for errors created in another realm. */
function isErrorLike(value: unknown): value is ErrorLike {
  return (
    isRecord(value) &&
    typeof value.message === 'string' &&
    (value.stack === undefined || typeof value.stack === 'string')
  );
}

/**
 * pino-http first runs errors through pino's standard serializer and hands the result to ours,
 * keeping the original error in a non-enumerable `raw` property. Work on the original so the
 * standard serializer's copy of every property is discarded.
 */
function unwrapPinoError(value: unknown): unknown {
  return isRecord(value) && isRecord(value.raw) ? value.raw : value;
}

/**
 * Error serializer for pino (the `err` key of a log entry).
 *
 * pino's default serializer copies every enumerable property of an error. Database and ORM errors
 * carry properties such as query parameters, row values or connection details, so only an explicit
 * allow-list is kept: type, sanitized message, codes and stack frames.
 */
export function serializeError(value: unknown): SerializedError {
  const error = unwrapPinoError(value);
  if (!isErrorLike(error)) {
    return { type: typeof error, message: sanitizeLogText(String(error)) };
  }

  const code =
    'code' in error && (typeof error.code === 'string' || typeof error.code === 'number')
      ? String(error.code)
      : undefined;
  const sqlState = getPostgresErrorCode(error);
  const stack = stackFrames(error.stack);

  return {
    type: typeof error.name === 'string' ? error.name : 'Error',
    message: sanitizeLogText(error.message),
    ...(code !== undefined && { code }),
    ...(sqlState !== undefined && { sqlState }),
    ...(stack !== undefined && { stack }),
  };
}

export interface SerializedRequest {
  id: unknown;
  method: string | undefined;
  /** URL path without the query string. */
  path: string;
  /** Names of the query parameters, never their values (they may hold tokens or personal data). */
  queryKeys?: string[];
}

/** Request serializer: id, method and path; no headers, no query values, no body. */
export function serializeRequest(req: IncomingMessage & { id?: unknown }): SerializedRequest {
  const url = req.url ?? '';
  const queryStart = url.indexOf('?');
  if (queryStart === -1) {
    return { id: req.id, method: req.method, path: url };
  }

  const queryKeys = [...new Set(new URLSearchParams(url.slice(queryStart + 1)).keys())].slice(
    0,
    MAX_QUERY_KEYS,
  );
  return {
    id: req.id,
    method: req.method,
    path: url.slice(0, queryStart),
    ...(queryKeys.length > 0 && { queryKeys }),
  };
}

export function serializeResponse(res: ServerResponse): { statusCode: number } {
  return { statusCode: res.statusCode };
}
