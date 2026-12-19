import { authorizedRequest } from './authorized-request';
import { getSessionSnapshot, updateSessionUser } from './session-store';
import { parseSessionUser, type SessionUser } from './session-types';

/** A tab asks at most this often; switching tabs back and forth does not flood the API. */
export const RECHECK_INTERVAL_MS = 30_000;

let lastCheck = Number.NEGATIVE_INFINITY;
let running: Promise<void> | undefined;

function sameUser(left: SessionUser, right: SessionUser): boolean {
  return (
    left.id === right.id &&
    left.role === right.role &&
    left.fullName === right.fullName &&
    left.email === right.email &&
    left.phone === right.phone
  );
}

async function check(): Promise<void> {
  try {
    // A role change or lock by an Admin revoked this tab's access token: authorizedRequest then
    // refreshes (the new session carries the new role) or ends the session (locked account).
    const fresh = await authorizedRequest('/me', { parse: parseSessionUser });
    const { status, user } = getSessionSnapshot();
    // Only for the same person: someone may have signed in as another user meanwhile.
    if (
      status === 'authenticated' &&
      user !== null &&
      user.id === fresh.id &&
      !sameUser(user, fresh)
    ) {
      updateSessionUser(fresh);
    }
  } catch {
    // An ended session is already handled by authorizedRequest; a network error waits for the
    // next check.
  }
}

/**
 * Asks the API who the signed-in user is now, when the tab comes back into view. An Admin may
 * have changed this user's role or locked the account from another device; the pages then adapt
 * (RequireAuth sends the user to the home page of the new role, or to the login page).
 */
export function recheckSession(now = Date.now()): Promise<void> {
  if (getSessionSnapshot().status !== 'authenticated' || now - lastCheck < RECHECK_INTERVAL_MS) {
    return running ?? Promise.resolve();
  }
  lastCheck = now;
  running ??= check().finally(() => {
    running = undefined;
  });
  return running;
}

/** Only for tests. */
export function resetSessionRecheck(): void {
  lastCheck = Number.NEGATIVE_INFINITY;
  running = undefined;
}
