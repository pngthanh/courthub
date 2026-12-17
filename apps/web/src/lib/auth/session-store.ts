import type { AuthSession, SessionUser } from './session-types';

/**
 * The session of this browser tab, kept in memory only (section 14 of the design).
 *
 * The access token lives in a module variable: never in localStorage, sessionStorage or a
 * readable cookie, so a script injected into the page cannot read it from storage, and it is gone
 * when the tab closes. After a reload the session comes back through POST /auth/refresh, which
 * uses the HttpOnly refresh cookie that page scripts cannot read at all.
 *
 * React reads the public part (status and user) through useSyncExternalStore; the token itself
 * is only handed to the API client.
 */

/**
 * - `loading`: not known yet (first render, session restore in progress).
 * - `authenticated`: signed in; `user` is set.
 * - `anonymous`: not signed in, or the session ended.
 * - `unavailable`: the session could not be checked (API unreachable); retrying may help.
 */
export type SessionStatus = 'loading' | 'authenticated' | 'anonymous' | 'unavailable';

export interface SessionSnapshot {
  status: SessionStatus;
  user: SessionUser | null;
  /** True when the user signed out on purpose (not an expired or revoked session). */
  signedOut?: boolean;
}

const LOADING: SessionSnapshot = { status: 'loading', user: null };

let accessToken: string | null = null;
let snapshot: SessionSnapshot = LOADING;
const listeners = new Set<() => void>();

/**
 * Increases with every sign-in and sign-out. A refresh that started before one of them must not
 * apply its late result: a slow restore must not undo a sign-in made meanwhile, and a refresh
 * still on the way must not sign the user back in after they signed out.
 */
let generation = 0;

function publish(next: SessionSnapshot): void {
  snapshot = next;
  for (const listener of listeners) {
    listener();
  }
}

export function subscribeToSession(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Same object until the session changes, as useSyncExternalStore requires. */
export function getSessionSnapshot(): SessionSnapshot {
  return snapshot;
}

/** On the server nobody is signed in yet: pages render their loading state. */
export function getServerSessionSnapshot(): SessionSnapshot {
  return LOADING;
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function currentSessionGeneration(): number {
  return generation;
}

/**
 * Starts (or renews) the session. With `expectedGeneration`, only if nobody signed in or out
 * since that value was read; returns whether the session was applied.
 */
export function startSession(session: AuthSession, expectedGeneration?: number): boolean {
  if (expectedGeneration !== undefined && expectedGeneration !== generation) {
    return false;
  }
  generation += 1;
  accessToken = session.accessToken;
  publish({ status: 'authenticated', user: session.user });
  return true;
}

/** After a profile change: same token, new profile data. */
export function updateSessionUser(user: SessionUser): void {
  if (snapshot.status === 'authenticated') {
    publish({ status: 'authenticated', user });
  }
}

export interface EndSessionOptions {
  /** Only end it if nobody signed in or out since this value was read. */
  expectedGeneration?: number;
  /** The user asked to sign out; protected pages then go home instead of to the login page. */
  signedOut?: boolean;
}

export function endSession(options: EndSessionOptions = {}): void {
  const { expectedGeneration, signedOut = false } = options;
  if (expectedGeneration !== undefined && expectedGeneration !== generation) {
    return;
  }
  generation += 1;
  accessToken = null;
  if (snapshot.status !== 'anonymous' || snapshot.signedOut !== signedOut) {
    publish({ status: 'anonymous', user: null, signedOut });
  }
}

/** The API could not be reached while restoring the session; the token, if any, is kept. */
export function markSessionUnavailable(): void {
  if (snapshot.status === 'loading') {
    publish({ status: 'unavailable', user: null });
  }
}

/** A new attempt to restore the session after `unavailable`. */
export function markSessionLoading(): void {
  if (snapshot.status === 'unavailable') {
    publish(LOADING);
  }
}

/** Back to the state of a fresh tab. Only for tests. */
export function resetSessionStore(): void {
  generation = 0;
  accessToken = null;
  snapshot = LOADING;
  listeners.clear();
}
