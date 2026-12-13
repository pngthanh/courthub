import { ApiError, ClientErrorCode, isApiErrorBody } from './api-error';
import { ResponseFormatError, type ResponseParser } from './response-format';

/** All API calls from the browser go through the Next.js rewrite at /api/v1 (next.config.ts). */
export const API_BASE_PATH = '/api/v1';

/**
 * True when the caller cancelled the request. fetch and response.json() then reject with an
 * AbortError, or with the reason the caller passed to `abort(reason)`.
 */
function wasCancelled(error: unknown, signal: AbortSignal | undefined): boolean {
  if (signal?.aborted === true) {
    return true;
  }
  return (
    typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError'
  );
}

/**
 * Reads a JSON body. Returns undefined when the response is not JSON or cannot be read (invalid
 * JSON, connection cut while the body arrives): the caller turns that into an ApiError.
 * A cancellation is rethrown unchanged, also when it happens after the headers have arrived.
 */
async function readJson(response: Response, signal: AbortSignal | undefined): Promise<unknown> {
  const contentType = response.headers.get('content-type') ?? '';
  if (!contentType.includes('application/json')) {
    return undefined;
  }
  try {
    return (await response.json()) as unknown;
  } catch (error) {
    if (wasCancelled(error, signal)) {
      throw error;
    }
    return undefined;
  }
}

/**
 * GET a JSON resource from the API.
 *
 * On 2xx the body is checked by `parse` (see response-format.ts) and the typed result is returned.
 * Every failure rejects with an ApiError whose `code` is either the API's own error code or one
 * of ClientErrorCode, so callers handle a single error type. The one exception is a request
 * cancelled through `signal`, before or after the headers arrived: its AbortError (or the reason
 * given to `abort()`) is passed through unchanged, because a cancelled request is not a failure
 * to report (TanStack Query cancels requests it no longer needs).
 */
export async function apiGet<T>(
  path: string,
  parse: ResponseParser<T>,
  init?: { signal?: AbortSignal },
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE_PATH}${path}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: init?.signal,
    });
  } catch (error) {
    if (wasCancelled(error, init?.signal)) {
      throw error;
    }
    throw new ApiError(0, ClientErrorCode.NetworkError, 'Network request failed');
  }

  const body = await readJson(response, init?.signal);

  if (response.ok) {
    if (body === undefined) {
      throw new ApiError(response.status, ClientErrorCode.UnexpectedResponse, 'Expected JSON');
    }
    try {
      return parse(body);
    } catch (error) {
      // The reason names the field that failed; it is for developers and never shown to users.
      const reason =
        error instanceof ResponseFormatError ? error.message : 'Response could not be read';
      throw new ApiError(response.status, ClientErrorCode.UnexpectedResponse, reason);
    }
  }

  if (isApiErrorBody(body)) {
    throw new ApiError(body.statusCode, body.code, body.message, body.requestId, body.details);
  }

  // A 5xx without the API error format comes from the Next.js proxy: the API did not answer.
  const code =
    response.status >= 500 ? ClientErrorCode.ApiUnreachable : ClientErrorCode.UnexpectedResponse;
  throw new ApiError(response.status, code, `Request failed with status ${response.status}`);
}
