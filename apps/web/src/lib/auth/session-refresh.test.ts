import { ApiError } from '@/lib/api/api-error';
import { apiError, CUSTOMER, deferredReply, FakeApi, sessionReply } from '@/test-support/fake-api';
import { REFRESH_LOCK_NAME, refreshSession } from './session-refresh';
import {
  endSession,
  getAccessToken,
  getSessionSnapshot,
  resetSessionStore,
  startSession,
} from './session-store';

describe('refreshSession', () => {
  beforeEach(() => {
    resetSessionStore();
  });

  afterEach(() => {
    Object.defineProperty(navigator, 'locks', { value: undefined, configurable: true });
  });

  it('stores the new token and user', async () => {
    const api = new FakeApi().on('POST /auth/refresh', sessionReply());
    await expect(refreshSession()).resolves.toBe(true);
    expect(getAccessToken()).toMatch(/^access-token-/);
    expect(getSessionSnapshot()).toMatchObject({ status: 'authenticated', user: CUSTOMER });
    // The cookie travels on its own; the request has no body and no Authorization header.
    expect(api.calls[0]).toMatchObject({ method: 'POST', body: undefined });
    expect(api.calls[0]?.headers.Authorization).toBeUndefined();
  });

  it('sends one request for many simultaneous callers (single-flight)', async () => {
    const reply = deferredReply();
    const api = new FakeApi().on('POST /auth/refresh', () => reply.promise);
    const results = Promise.all([refreshSession(), refreshSession(), refreshSession()]);
    reply.resolve(sessionReply());
    await expect(results).resolves.toEqual([true, true, true]);
    expect(api.callsTo('POST /auth/refresh')).toHaveLength(1);

    // Once finished, the next call asks again.
    await refreshSession();
    expect(api.callsTo('POST /auth/refresh')).toHaveLength(2);
  });

  it('holds the cross-tab Web Lock while refreshing', async () => {
    const request = jest.fn((_name: string, work: () => Promise<unknown>) => work());
    Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true });
    new FakeApi().on('POST /auth/refresh', sessionReply());

    await refreshSession();
    expect(request).toHaveBeenCalledWith(REFRESH_LOCK_NAME, expect.any(Function));
  });

  it.each([
    [401, 'UNAUTHORIZED'],
    [401, 'REFRESH_TOKEN_REUSED'],
    [403, 'ACCOUNT_LOCKED'],
  ])('ends the session on %i %s', async (status, code) => {
    startSession({ accessToken: 'old', expiresIn: 900, user: CUSTOMER });
    new FakeApi().on('POST /auth/refresh', apiError(status, code));
    await expect(refreshSession()).resolves.toBe(false);
    expect(getAccessToken()).toBeNull();
    expect(getSessionSnapshot().status).toBe('anonymous');
  });

  it('keeps the session and rejects when the API cannot be asked', async () => {
    startSession({ accessToken: 'old', expiresIn: 900, user: CUSTOMER });
    new FakeApi().on('POST /auth/refresh', apiError(503, 'SERVICE_BUSY'));
    await expect(refreshSession()).rejects.toBeInstanceOf(ApiError);
    expect(getAccessToken()).toBe('old');
  });

  it('does not sign the user back in when they signed out during the refresh', async () => {
    const reply = deferredReply();
    new FakeApi().on('POST /auth/refresh', () => reply.promise);
    const pending = refreshSession();
    endSession({ signedOut: true });
    reply.resolve(sessionReply());
    await expect(pending).resolves.toBe(false);
    expect(getAccessToken()).toBeNull();
  });
});
