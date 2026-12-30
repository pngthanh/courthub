/**
 * Error format returned by the CourtHub API (see ErrorResponseDto in apps/api).
 * The web app never shows `message` to users; it shows a Vietnamese text chosen from `code`.
 */
export interface ApiErrorBody {
  statusCode: number;
  code: string;
  message: string;
  details?: unknown;
  requestId: string;
  timestamp: string;
}

/** Codes produced by the web app itself when no API error body is available. */
export const ClientErrorCode = {
  /** The browser could not reach the web server at all (offline, DNS, ...). */
  NetworkError: 'NETWORK_ERROR',
  /** The web server answered, but the API behind it did not (stopped, crashed, wrong URL). */
  ApiUnreachable: 'API_UNREACHABLE',
  /**
   * Something answered, but not with what was expected: a 2xx body that fails its runtime check,
   * or a non-JSON 4xx that is not the API error format.
   */
  UnexpectedResponse: 'UNEXPECTED_RESPONSE',
  /** A failure inside the web app itself (a bug), not an answer from the server. */
  UnknownError: 'UNKNOWN_ERROR',
} as const;

export class ApiError extends Error {
  override readonly name = 'ApiError';

  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly requestId?: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export function isApiErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.statusCode === 'number' &&
    typeof candidate.code === 'string' &&
    typeof candidate.message === 'string' &&
    typeof candidate.requestId === 'string'
  );
}

/** The code a text is chosen by, also for failures that never reached the API. */
export function errorCodeOf(error: unknown): string {
  return error instanceof ApiError ? error.code : ClientErrorCode.UnknownError;
}
