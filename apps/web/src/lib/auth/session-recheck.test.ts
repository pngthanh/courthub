import { waitFor } from '@testing-library/react';
import { apiError, CUSTOMER, FakeApi, sessionReply, STAFF } from '@/test-support/fake-api';
import { RECHECK_INTERVAL_MS, recheckSession, resetSessionRecheck } from './session-recheck';
import { getSessionSnapshot, resetSessionStore, startSession } from './session-store';

describe('recheckSession', () => {
  beforeEach(() => {
    resetSessionStore();
    resetSessionRecheck();
  });

  it('does nothing without a session', async () => {
    const fake = new FakeApi();
    await recheckSession();
    expect(fake.calls).toHaveLength(0);
  });

  it('takes the new role after an Admin changed it (revoked token, then refresh)', async () => {
    startSession({ accessToken: 'old-role-token', expiresIn: 900, user: CUSTOMER });
    let first = true;
    const fake = new FakeApi()
      .on('GET /me', () => {
        if (first) {
          first = false;
          return apiError(401, 'TOKEN_REVOKED');
        }
        return { status: 200, body: { ...CUSTOMER, role: 'STAFF' } };
      })
      .on('POST /auth/refresh', sessionReply({ ...CUSTOMER, role: 'STAFF' }));

    await recheckSession();

    expect(getSessionSnapshot()).toMatchObject({
      status: 'authenticated',
      user: { role: 'STAFF' },
    });
    expect(fake.callsTo('POST /auth/refresh')).toHaveLength(1);
    expect(fake.callsTo('GET /me')).toHaveLength(2);
  });

  it('ends the session of a locked account', async () => {
    startSession({ accessToken: 'token', expiresIn: 900, user: STAFF });
    new FakeApi().on('GET /me', apiError(403, 'ACCOUNT_LOCKED'));
    await recheckSession();
    expect(getSessionSnapshot().status).toBe('anonymous');
  });

  it('asks at most once per interval and shares a running check', async () => {
    startSession({ accessToken: 'token', expiresIn: 900, user: CUSTOMER });
    const fake = new FakeApi().on('GET /me', { status: 200, body: CUSTOMER });
    const start = 1_000_000;
    await Promise.all([recheckSession(start), recheckSession(start + 10)]);
    await recheckSession(start + RECHECK_INTERVAL_MS - 1);
    expect(fake.callsTo('GET /me')).toHaveLength(1);
    await recheckSession(start + RECHECK_INTERVAL_MS);
    await waitFor(() => {
      expect(fake.callsTo('GET /me')).toHaveLength(2);
    });
  });

  it('keeps the session when the API cannot be reached', async () => {
    startSession({ accessToken: 'token', expiresIn: 900, user: CUSTOMER });
    new FakeApi().on('GET /me', { status: 503 });
    await recheckSession();
    expect(getSessionSnapshot()).toMatchObject({ status: 'authenticated', user: CUSTOMER });
  });
});
