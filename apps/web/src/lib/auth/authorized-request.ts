import { apiRequest, type ApiRequestOptions } from '@/lib/api/api-client';
import { ApiError } from '@/lib/api/api-error';
import { refreshSession } from './session-refresh';
import { endSession, getAccessToken } from './session-store';

const ACCOUNT_LOCKED = 'ACCOUNT_LOCKED';

function notSignedIn(): ApiError {
  return new ApiError(401, 'UNAUTHORIZED', 'Not signed in');
}

function hasTokenOtherThan(rejected: string | null): boolean {
  const current = getAccessToken();
  return current !== null && current !== rejected;
}

/**
 * Gets an access token other than `rejected` (null: none yet). If another request already
 * replaced it meanwhile, that token is used without asking the server again.
 */
async function renewAfter(rejected: string | null): Promise<boolean> {
  if (hasTokenOtherThan(rejected)) {
    return true;
  }
  await refreshSession();
  return hasTokenOtherThan(rejected);
}

/**
 * apiRequest for endpoints that need the signed-in user.
 *
 * - Sends the in-memory access token.
 * - On 401 (token expired, or revoked by a role or password change), renews the session once
 *   and repeats the request once. A second 401 is returned to the caller: there is never a loop.
 * - When the session cannot be renewed, or the account is locked, the session ends here, and the
 *   pages that need a signed-in user send the visitor to the login page.
 */
export async function authorizedRequest<T>(
  path: string,
  options: Omit<ApiRequestOptions<T>, 'accessToken'>,
): Promise<T> {
  let token = getAccessToken();
  if (token === null) {
    if (!(await renewAfter(null))) {
      throw notSignedIn();
    }
    token = getAccessToken();
  }

  try {
    return await apiRequest(path, { ...options, accessToken: token ?? undefined });
  } catch (error) {
    if (!(error instanceof ApiError)) {
      throw error;
    }
    if (error.code === ACCOUNT_LOCKED) {
      endSession();
      throw error;
    }
    if (error.status !== 401) {
      throw error;
    }
    if (!(await renewAfter(token))) {
      throw error;
    }
    return apiRequest(path, { ...options, accessToken: getAccessToken() ?? undefined });
  }
}
