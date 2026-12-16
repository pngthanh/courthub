import { apiRequest } from '@/lib/api/api-client';
import { ApiError } from '@/lib/api/api-error';
import { currentSessionGeneration, endSession, startSession } from './session-store';
import { parseAuthSession } from './session-types';

/** Name of the Web Lock shared by every CourtHub tab of this browser. */
export const REFRESH_LOCK_NAME = 'courthub:session-refresh';

let inFlight: Promise<boolean> | undefined;

/**
 * Runs `work` while holding the cross-tab refresh lock (Web Locks API), so two tabs never send
 * the same refresh cookie at the same moment: the second tab waits, then refreshes with the
 * cookie the first one received. Browsers without Web Locks run `work` directly; the server's
 * 20-second grace period still keeps them signed in (section 12 of the design).
 */
async function withRefreshLock<T>(work: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (locks === undefined) {
    return work();
  }
  return locks.request(REFRESH_LOCK_NAME, work);
}

async function runRefresh(): Promise<boolean> {
  return withRefreshLock(async () => {
    const generation = currentSessionGeneration();
    try {
      const session = await apiRequest('/auth/refresh', {
        method: 'POST',
        parse: parseAuthSession,
      });
      // False when the user signed in or out while the request was on its way.
      return startSession(session, generation);
    } catch (error) {
      // 401/403: no cookie, expired, revoked, reused or locked. The session is over.
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        endSession({ expectedGeneration: generation });
        return false;
      }
      // Network error, rate limit, busy database: the session may still be fine.
      throw error;
    }
  });
}

/**
 * Asks the API for a new access token using the refresh cookie.
 *
 * Single-flight: while a refresh is running, every caller in this tab gets the same promise, so
 * ten requests that fail with 401 together cause one refresh, not ten. Resolves true when the
 * session was renewed, false when it is over; rejects when the API could not be asked.
 */
export function refreshSession(): Promise<boolean> {
  inFlight ??= runRefresh().finally(() => {
    inFlight = undefined;
  });
  return inFlight;
}
