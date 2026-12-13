import { ApiError } from '@/lib/api/api-error';
import { ResponseFormatError } from '@/lib/api/response-format';
import { deriveSystemStatus, type HealthResponse, parseHealthResponse } from './system-health';

const healthy: HealthResponse = {
  status: 'ok',
  checks: { database: { status: 'up', latencyMs: 4 } },
  uptimeSeconds: 120,
  timestamp: '2027-01-05T10:00:00.000Z',
};

describe('parseHealthResponse', () => {
  it('returns a typed copy of a valid body', () => {
    expect(parseHealthResponse(healthy)).toEqual(healthy);
  });

  it('accepts a body without the optional latency', () => {
    const body = { ...healthy, checks: { database: { status: 'up' } } };

    expect(parseHealthResponse(body).checks.database).toEqual({ status: 'up' });
  });

  it('keeps only the known fields', () => {
    const body = { ...healthy, extra: 'ignored', checks: { database: { status: 'up', x: 1 } } };

    expect(parseHealthResponse(body)).toEqual({
      ...healthy,
      checks: { database: { status: 'up' } },
    });
  });

  it.each<[string, unknown]>([
    ['null', null],
    ['undefined', undefined],
    ['a string', 'ok'],
    ['an array', [healthy]],
    ['an empty object', {}],
    ['another status', { ...healthy, status: 'degraded' }],
    ['missing checks', { ...healthy, checks: undefined }],
    ['checks as null', { ...healthy, checks: null }],
    ['missing checks.database', { ...healthy, checks: {} }],
    ['checks.database as a string', { ...healthy, checks: { database: 'up' } }],
    ['an unknown database status', { ...healthy, checks: { database: { status: 'UP' } } }],
    ['"ok" with the database down', { ...healthy, checks: { database: { status: 'down' } } }],
    ['latency as a string', { ...healthy, checks: { database: { status: 'up', latencyMs: '4' } } }],
    ['a negative latency', { ...healthy, checks: { database: { status: 'up', latencyMs: -1 } } }],
    [
      'a NaN latency',
      { ...healthy, checks: { database: { status: 'up', latencyMs: Number.NaN } } },
    ],
    ['missing uptime', { ...healthy, uptimeSeconds: undefined }],
    ['uptime as a string', { ...healthy, uptimeSeconds: '120' }],
    ['an infinite uptime', { ...healthy, uptimeSeconds: Number.POSITIVE_INFINITY }],
    ['a negative uptime', { ...healthy, uptimeSeconds: -5 }],
    ['missing timestamp', { ...healthy, timestamp: undefined }],
    ['an unreadable timestamp', { ...healthy, timestamp: 'not a date' }],
    ['a numeric timestamp', { ...healthy, timestamp: 1_767_607_200_000 }],
    ['a timestamp that is a numeric string', { ...healthy, timestamp: '1' }],
    ['a date without a time', { ...healthy, timestamp: '2027-01-05' }],
    ['a date that does not exist', { ...healthy, timestamp: '2026-02-30T10:00:00.000Z' }],
    ['a local time without a time zone', { ...healthy, timestamp: '2027-01-05T10:00:00.000' }],
  ])('rejects %s', (_label, body) => {
    expect(() => parseHealthResponse(body)).toThrow(ResponseFormatError);
  });
});

describe('deriveSystemStatus', () => {
  it('is operational when the health check succeeds', () => {
    expect(deriveSystemStatus(healthy, null)).toEqual({
      overall: 'operational',
      api: 'operational',
      database: 'operational',
      databaseLatencyMs: 4,
      apiUptimeSeconds: 120,
    });
  });

  it('blames the database when the API reports it down', () => {
    const error = new ApiError(503, 'SERVICE_UNAVAILABLE', 'Unavailable', 'req-1', {
      checks: { database: { status: 'down' } },
    });

    expect(deriveSystemStatus(undefined, error)).toEqual({
      overall: 'degraded',
      api: 'operational',
      database: 'down',
      errorCode: 'SERVICE_UNAVAILABLE',
      requestId: 'req-1',
    });
  });

  it('marks the API as degraded when it answers with another error', () => {
    const error = new ApiError(500, 'INTERNAL_ERROR', 'Oops', 'req-2');

    expect(deriveSystemStatus(undefined, error)).toMatchObject({
      overall: 'degraded',
      api: 'degraded',
      database: 'unknown',
      errorCode: 'INTERNAL_ERROR',
    });
  });

  it.each(['API_UNREACHABLE', 'NETWORK_ERROR'])('marks the API as down for %s', (code) => {
    expect(deriveSystemStatus(undefined, new ApiError(0, code, 'x'))).toEqual({
      overall: 'down',
      api: 'down',
      database: 'unknown',
      errorCode: code,
    });
  });

  it('marks the API as degraded, not down, when it answers with unexpected data', () => {
    const error = new ApiError(200, 'UNEXPECTED_RESPONSE', 'uptimeSeconds must be a number');

    expect(deriveSystemStatus(undefined, error)).toEqual({
      overall: 'degraded',
      api: 'degraded',
      database: 'unknown',
      errorCode: 'UNEXPECTED_RESPONSE',
    });
  });

  it('ignores malformed details instead of guessing the database state', () => {
    const error = new ApiError(503, 'SERVICE_UNAVAILABLE', 'Unavailable', 'req-3', {
      checks: 'down',
    });

    expect(deriveSystemStatus(undefined, error)).toMatchObject({
      api: 'degraded',
      database: 'unknown',
    });
  });

  it('reports an unknown state for a failure that is not an ApiError', () => {
    expect(deriveSystemStatus(undefined, new Error('weird'))).toEqual({
      overall: 'degraded',
      api: 'unknown',
      database: 'unknown',
      errorCode: 'UNKNOWN_ERROR',
    });
  });

  it('shows the latest error even while older data is still cached', () => {
    const error = new ApiError(0, 'NETWORK_ERROR', 'offline');

    expect(deriveSystemStatus(healthy, error)).toMatchObject({ overall: 'down', api: 'down' });
  });
});
