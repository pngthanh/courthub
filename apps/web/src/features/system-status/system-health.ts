import { apiGet } from '@/lib/api/api-client';
import { ApiError, ClientErrorCode } from '@/lib/api/api-error';
import {
  isIsoUtcTimestamp,
  isNonNegativeNumber,
  isRecord,
  ResponseFormatError,
} from '@/lib/api/response-format';

/**
 * Body of a successful GET /api/v1/health (HealthResponseDto in apps/api).
 * The API answers 200 only when PostgreSQL is up; a down database is a 503 error instead.
 */
export interface HealthResponse {
  status: 'ok';
  checks: { database: { status: 'up'; latencyMs?: number } };
  uptimeSeconds: number;
  timestamp: string;
}

/**
 * Checks the health body at runtime and returns a typed copy with only the known fields.
 * Throws ResponseFormatError for anything else, including a contradictory body that says
 * `status: "ok"` while reporting the database down.
 */
export function parseHealthResponse(value: unknown): HealthResponse {
  if (!isRecord(value)) {
    throw new ResponseFormatError('Health response must be a JSON object');
  }
  if (value.status !== 'ok') {
    throw new ResponseFormatError('Health response status must be "ok"');
  }
  const checks = value.checks;
  if (!isRecord(checks) || !isRecord(checks.database)) {
    throw new ResponseFormatError('Health response must contain checks.database');
  }
  const database = checks.database;
  if (database.status !== 'up') {
    throw new ResponseFormatError('checks.database.status must be "up" when status is "ok"');
  }
  if (database.latencyMs !== undefined && !isNonNegativeNumber(database.latencyMs)) {
    throw new ResponseFormatError('checks.database.latencyMs must be a non-negative number');
  }
  if (!isNonNegativeNumber(value.uptimeSeconds)) {
    throw new ResponseFormatError('uptimeSeconds must be a non-negative number');
  }
  if (!isIsoUtcTimestamp(value.timestamp)) {
    throw new ResponseFormatError(
      'timestamp must be an ISO 8601 UTC time such as 2027-01-05T10:00:00.000Z',
    );
  }

  return {
    status: 'ok',
    checks: {
      database:
        database.latencyMs === undefined
          ? { status: 'up' }
          : { status: 'up', latencyMs: database.latencyMs },
    },
    uptimeSeconds: value.uptimeSeconds,
    timestamp: value.timestamp,
  };
}

export function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return apiGet('/health', parseHealthResponse, { signal });
}

export type ComponentState = 'operational' | 'degraded' | 'down' | 'unknown';

export interface SystemStatus {
  overall: 'operational' | 'degraded' | 'down';
  api: ComponentState;
  database: ComponentState;
  databaseLatencyMs?: number;
  apiUptimeSeconds?: number;
  /** Set when something failed: drives the Vietnamese error message. */
  errorCode?: string;
  /** Request id from the API, shown so a user can quote it when reporting a problem. */
  requestId?: string;
}

/** Codes that mean no answer came back from the API at all. */
const NO_ANSWER_CODES = new Set<string>([
  ClientErrorCode.NetworkError,
  ClientErrorCode.ApiUnreachable,
]);

function databaseReportedDown(details: unknown): boolean {
  if (!isRecord(details) || !isRecord(details.checks) || !isRecord(details.checks.database)) {
    return false;
  }
  return details.checks.database.status === 'down';
}

/**
 * Turns the result of the health request into what the status card displays.
 *
 * - 200 with a valid body: everything works.
 * - 503 SERVICE_UNAVAILABLE naming the database: the API answers, PostgreSQL does not.
 * - Any other API error, or an answer that fails the runtime check (UNEXPECTED_RESPONSE):
 *   something answered but misbehaves; the database state is unknown.
 * - No answer at all (network error, proxy 5xx): the API is down; the database state is unknown.
 * - Anything that is not an ApiError is a bug in the web app: nothing is known about the API.
 */
export function deriveSystemStatus(data: HealthResponse | undefined, error: unknown): SystemStatus {
  if (data !== undefined && error == null) {
    return {
      overall: 'operational',
      api: 'operational',
      database: 'operational',
      databaseLatencyMs: data.checks.database.latencyMs,
      apiUptimeSeconds: data.uptimeSeconds,
    };
  }

  if (!(error instanceof ApiError)) {
    return {
      overall: 'degraded',
      api: 'unknown',
      database: 'unknown',
      errorCode: ClientErrorCode.UnknownError,
    };
  }

  if (NO_ANSWER_CODES.has(error.code)) {
    return { overall: 'down', api: 'down', database: 'unknown', errorCode: error.code };
  }

  const databaseDown = databaseReportedDown(error.details);
  return {
    overall: 'degraded',
    api: databaseDown ? 'operational' : 'degraded',
    database: databaseDown ? 'down' : 'unknown',
    errorCode: error.code,
    requestId: error.requestId,
  };
}
