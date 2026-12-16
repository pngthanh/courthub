import {
  currentSessionGeneration,
  endSession,
  getAccessToken,
  getSessionSnapshot,
  markSessionLoading,
  markSessionUnavailable,
  resetSessionStore,
  startSession,
  subscribeToSession,
  updateSessionUser,
} from './session-store';
import type { AuthSession } from './session-types';

const session: AuthSession = {
  accessToken: 'token-1',
  expiresIn: 900,
  user: {
    id: 'u1',
    email: 'an@example.com',
    fullName: 'An',
    phone: '0912345678',
    role: 'CUSTOMER',
    createdAt: '2027-01-01T08:00:00.000Z',
  },
};

describe('session store', () => {
  beforeEach(() => {
    resetSessionStore();
  });

  it('starts loading, then holds the token and the user', () => {
    expect(getSessionSnapshot()).toEqual({ status: 'loading', user: null });
    startSession(session);
    expect(getAccessToken()).toBe('token-1');
    expect(getSessionSnapshot()).toEqual({ status: 'authenticated', user: session.user });
  });

  it('notifies subscribers and returns the same snapshot until something changes', () => {
    const listener = jest.fn();
    const unsubscribe = subscribeToSession(listener);
    const before = getSessionSnapshot();
    expect(getSessionSnapshot()).toBe(before);
    startSession(session);
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    endSession();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('forgets the token on sign-out and remembers that it was on purpose', () => {
    startSession(session);
    endSession({ signedOut: true });
    expect(getAccessToken()).toBeNull();
    expect(getSessionSnapshot()).toEqual({ status: 'anonymous', user: null, signedOut: true });
  });

  it('ignores a late result that started before a sign-in or sign-out', () => {
    const generation = currentSessionGeneration();
    startSession(session);
    expect(startSession({ ...session, accessToken: 'stale' }, generation)).toBe(false);
    endSession({ expectedGeneration: generation });
    expect(getAccessToken()).toBe('token-1');
  });

  it('updates the profile of a signed-in user only', () => {
    updateSessionUser({ ...session.user, fullName: 'Nobody' });
    expect(getSessionSnapshot().user).toBeNull();
    startSession(session);
    updateSessionUser({ ...session.user, fullName: 'An Nguyễn' });
    expect(getSessionSnapshot().user?.fullName).toBe('An Nguyễn');
  });

  it('marks the session unavailable while loading, and loading again for a retry', () => {
    markSessionUnavailable();
    expect(getSessionSnapshot().status).toBe('unavailable');
    markSessionLoading();
    expect(getSessionSnapshot().status).toBe('loading');
  });
});
