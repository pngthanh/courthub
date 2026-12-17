/**
 * Runtime checks for API response bodies.
 *
 * `response.json()` returns `unknown` data: a TypeScript type or an `as` assertion only describes
 * what we expect, it does not check anything when the app runs. Every successful response is
 * therefore passed through a parser that checks the shape and returns a typed copy, or throws
 * ResponseFormatError. apiGet turns that error into ApiError(UNEXPECTED_RESPONSE).
 */

/** Thrown by a parser when a successful response does not have the expected shape. */
export class ResponseFormatError extends Error {
  override readonly name = 'ResponseFormatError';
}

/** Checks a JSON value at runtime and returns it typed, or throws ResponseFormatError. */
export type ResponseParser<T> = (value: unknown) => T;

/** A plain JSON object (not null and not an array). */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

const ISO_UTC_TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/**
 * A timestamp in the exact form the CourtHub API sends: the output of `Date.toISOString()`, in UTC
 * with milliseconds, for example `2027-01-05T10:00:00.000Z`.
 *
 * `Date.parse` alone is not enough: it accepts `"1"` (a year) and rolls a day that does not exist
 * (`2026-02-30`) over into the next month. The pattern fixes the shape, and the round trip through
 * `toISOString` rejects dates and times that do not exist.
 */
export function isIsoUtcTimestamp(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_UTC_TIMESTAMP.test(value)) {
    return false;
  }
  const time = Date.parse(value);
  return !Number.isNaN(time) && new Date(time).toISOString() === value;
}

/** For endpoints that answer 204 No Content. */
export function parseNoContent(value: unknown): undefined {
  if (value !== undefined) {
    throw new ResponseFormatError('Expected no content');
  }
  return undefined;
}
