import { parseNoContent } from '@/lib/api/response-format';
import { apiError, CUSTOMER, FakeApi, sessionReply } from '@/test-support/fake-api';
import { authorizedRequest } from './authorized-request';
import {
  getAccessToken,
  getSessionSnapshot,
  resetSessionStore,
  startSession,
} from './session-store';

const passThrough = (value: unknown) => value;

function signIn(token = 'token-1'): void {
  startSession({ accessToken: token, expiresIn: 900, user: CUSTOMER });
}

describe('authorizedRequest', () => {
  beforeEach(() => {
    resetSessionStore();
  });

  it('sends the access token of the session', async () => {
    signIn();
    const api = new FakeApi().on('GET /me', { status: 200, body: CUSTOMER });
    await expect(authorizedRequest('/me', { parse: passThrough })).resolves.toEqual(CUSTOMER);
    expect(api.calls[0]?.headers.Authorization).toBe('Bearer token-1');
  });

  it('renews an expired token once and repeats the request', async () => {
    signIn('expired');
    const api = new FakeApi()
      .on('GET /me', (call) =>
        call.headers.Authorization === 'Bearer expired'
          ? apiError(401, 'UNAUTHORIZED')
          : { status: 200, body: CUSTOMER },
      )
      .on('POST /auth/refresh', sessionReply());

    await expect(authorizedRequest('/me', { parse: passThrough })).resolves.toEqual(CUSTOMER);
    expect(api.calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      'GET /me',
      'POST /auth/refresh',
      'GET /me',
    ]);
  });

  it('never loops: a second 401 after a successful refresh is returned to the caller', async () => {
    signIn();
    const api = new FakeApi()
      .on('GET /me', apiError(401, 'TOKEN_REVOKED'))
      .on('POST /auth/refresh', sessionReply());

    await expect(authorizedRequest('/me', { parse: passThrough })).rejects.toMatchObject({
      status: 401,
      code: 'TOKEN_REVOKED',
    });
    expect(api.callsTo('GET /me')).toHaveLength(2);
    expect(api.callsTo('POST /auth/refresh')).toHaveLength(1);
  });

  it('refreshes once for many requests that fail together', async () => {
    signIn('expired');
    const api = new FakeApi()
      .on('GET /me', (call) =>
        call.headers.Authorization === 'Bearer expired'
          ? apiError(401, 'UNAUTHORIZED')
          : { status: 200, body: CUSTOMER },
      )
      .on('POST /auth/refresh', sessionReply());

    await Promise.all(
      Array.from({ length: 4 }, () => authorizedRequest('/me', { parse: passThrough })),
    );
    expect(api.callsTo('POST /auth/refresh')).toHaveLength(1);
    expect(api.callsTo('GET /me')).toHaveLength(8);
  });

  it('ends the session when it cannot be renewed', async () => {
    signIn();
    new FakeApi()
      .on('GET /me', apiError(401, 'UNAUTHORIZED'))
      .on('POST /auth/refresh', apiError(401, 'REFRESH_TOKEN_REUSED'));

    await expect(authorizedRequest('/me', { parse: passThrough })).rejects.toMatchObject({
      status: 401,
    });
    expect(getSessionSnapshot().status).toBe('anonymous');
    expect(getAccessToken()).toBeNull();
  });

  it('ends the session at once for a locked account', async () => {
    signIn();
    const api = new FakeApi().on('PATCH /me', apiError(403, 'ACCOUNT_LOCKED'));
    await expect(
      authorizedRequest('/me', { method: 'PATCH', body: { fullName: 'X' }, parse: passThrough }),
    ).rejects.toMatchObject({ code: 'ACCOUNT_LOCKED' });
    expect(getSessionSnapshot().status).toBe('anonymous');
    expect(api.callsTo('POST /auth/refresh')).toHaveLength(0);
  });

  it('passes other errors through without refreshing', async () => {
    signIn();
    const api = new FakeApi().on('PATCH /me', apiError(409, 'PHONE_TAKEN', { fields: ['phone'] }));
    await expect(
      authorizedRequest('/me', { method: 'PATCH', body: {}, parse: passThrough }),
    ).rejects.toMatchObject({ code: 'PHONE_TAKEN' });
    expect(api.callsTo('POST /auth/refresh')).toHaveLength(0);
  });

  it('restores the session first when the tab has no token yet', async () => {
    const api = new FakeApi()
      .on('POST /auth/refresh', sessionReply())
      .on('POST /auth/logout', { status: 204 })
      .on('GET /me', { status: 200, body: CUSTOMER });
    await authorizedRequest('/me', { parse: passThrough });
    expect(api.calls.map((call) => call.path)).toEqual(['/auth/refresh', '/me']);
    await expect(
      authorizedRequest('/auth/logout', { method: 'POST', parse: parseNoContent }),
    ).resolves.toBeUndefined();
  });

  it('rejects with 401 without calling the endpoint when nobody is signed in', async () => {
    const api = new FakeApi().on('POST /auth/refresh', apiError(401, 'UNAUTHORIZED'));
    await expect(authorizedRequest('/me', { parse: passThrough })).rejects.toMatchObject({
      status: 401,
    });
    expect(api.callsTo('GET /me')).toHaveLength(0);
  });
});
