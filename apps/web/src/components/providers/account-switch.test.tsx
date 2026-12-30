import { act, screen, waitFor } from '@testing-library/react';
import { RequireAuth } from '@/components/auth/require-auth';
import { MyBookingsView } from '@/features/bookings/my-bookings-view';
import { announceAuthEvent } from '@/lib/auth/auth-channel';
import { endSession, resetSessionStore, startSession } from '@/lib/auth/session-store';
import { CUSTOMER, deferredReply, FakeApi, sessionReply } from '@/test-support/fake-api';
import { booking } from '@/test-support/m6-fixtures';
import { navigation } from '@/test-support/next-navigation';
import { renderSettled } from '@/test-support/render';

jest.mock('next/navigation', () => jest.requireActual('../../test-support/next-navigation').mock);
jest.mock('../../lib/auth/auth-channel', () => {
  const listeners = new Set<(event: string) => void>();
  return {
    announceAuthEvent: (event: string) => {
      listeners.forEach((listener) => {
        listener(event);
      });
    },
    listenToAuthEvents: (listener: (event: string) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});

const OTHER = {
  ...CUSTOMER,
  id: '9d4e5f6a-0d6b-4c55-9a64-0b1f3f0a2b14',
  email: 'binh@example.com',
  fullName: 'Phạm Văn Bình',
} as const;

function listOf(code: string) {
  return {
    status: 200,
    body: {
      items: [booking({ code, status: 'CONFIRMED', holdActive: false, holdExpiresAt: null })],
      pagination: { page: 1, pageSize: 10, totalItems: 1, totalPages: 1 },
      serverTime: '2027-01-05T03:00:00.000Z',
    },
  };
}

function page() {
  return (
    <RequireAuth>
      <MyBookingsView />
    </RequireAuth>
  );
}

function sessionOf(user: typeof CUSTOMER | typeof OTHER) {
  return { accessToken: `token-of-${user.email}`, expiresIn: 900, user: { ...user } };
}

describe('changing the account in one tab', () => {
  beforeEach(() => {
    resetSessionStore();
    navigation.reset('/me/bookings');
  });

  it('shows nothing of the first customer after their session ended and another one signs in', async () => {
    const second = deferredReply();
    const api = new FakeApi()
      .on('POST /auth/refresh', sessionReply(CUSTOMER))
      .on('GET /me/bookings', listOf('CHOFFIRST1'));
    await renderSettled(page());
    await screen.findByText('CHOFFIRST1');

    // The session is over (expired or revoked), nobody pressed "Đăng xuất".
    act(() => {
      endSession();
    });
    api.on('GET /me/bookings', () => second.promise);
    act(() => {
      startSession(sessionOf(OTHER));
    });

    expect(await screen.findByText('Đang tải lịch đặt…')).toBeInTheDocument();
    expect(screen.queryByText('CHOFFIRST1')).not.toBeInTheDocument();
    act(() => {
      second.resolve(listOf('CHSECOND22'));
    });
    expect(await screen.findByText('CHSECOND22')).toBeInTheDocument();
  });

  it('drops the page of the first customer when another tab signs in as someone else', async () => {
    const second = deferredReply();
    const api = new FakeApi()
      .on('POST /auth/refresh', sessionReply(CUSTOMER))
      .on('GET /me/bookings', listOf('CHOFFIRST1'));
    await renderSettled(page());
    await screen.findByText('CHOFFIRST1');

    api.on('POST /auth/refresh', sessionReply(OTHER)).on('GET /me/bookings', () => second.promise);
    act(() => {
      announceAuthEvent('signed-in');
    });

    await waitFor(() => {
      expect(screen.queryByText('CHOFFIRST1')).not.toBeInTheDocument();
    });
    act(() => {
      second.resolve(listOf('CHSECOND22'));
    });
    expect(await screen.findByText('CHSECOND22')).toBeInTheDocument();
  });

  it('keeps what is on screen when the same customer gets a new access token', async () => {
    const api = new FakeApi()
      .on('POST /auth/refresh', sessionReply(CUSTOMER))
      .on('GET /me/bookings', listOf('CHOFFIRST1'));
    await renderSettled(page());
    await screen.findByText('CHOFFIRST1');
    const asked = api.callsTo('GET /me/bookings?page=1&pageSize=10').length;

    act(() => {
      startSession(sessionOf(CUSTOMER));
    });

    expect(screen.getByText('CHOFFIRST1')).toBeInTheDocument();
    expect(api.callsTo('GET /me/bookings?page=1&pageSize=10')).toHaveLength(asked);
  });
});
