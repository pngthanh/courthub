import { screen, waitFor } from '@testing-library/react';
import { Role } from '@/lib/auth/roles';
import { endSession, resetSessionStore } from '@/lib/auth/session-store';
import { apiError, CUSTOMER, FakeApi, sessionReply, STAFF } from '@/test-support/fake-api';
import { navigation } from '@/test-support/next-navigation';
import { renderWithProviders } from '@/test-support/render';
import { act } from 'react';
import { RequireAuth } from './require-auth';

jest.mock('next/navigation', () => jest.requireActual('../../test-support/next-navigation').mock);

function renderProtected(roles?: readonly Role[]) {
  return renderWithProviders(
    <RequireAuth roles={roles}>
      <p>Nội dung riêng</p>
    </RequireAuth>,
  );
}

describe('RequireAuth', () => {
  beforeEach(() => {
    resetSessionStore();
    navigation.reset('/account');
  });

  it('shows a loading status while the session is restored, then the page', async () => {
    new FakeApi().on('POST /auth/refresh', sessionReply(CUSTOMER));
    renderProtected();
    expect(screen.getByRole('status')).toHaveTextContent('Đang kiểm tra phiên đăng nhập…');
    expect(await screen.findByText('Nội dung riêng')).toBeInTheDocument();
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it('sends a visitor without a session to the login page and back afterwards', async () => {
    new FakeApi().on('POST /auth/refresh', apiError(401, 'UNAUTHORIZED'));
    renderProtected();
    await waitFor(() => {
      expect(navigation.replace).toHaveBeenCalledWith('/login?next=%2Faccount');
    });
    expect(screen.queryByText('Nội dung riêng')).not.toBeInTheDocument();
  });

  it('keeps the query string of the page in the way back from the login page', async () => {
    // The booking page keeps the customer's choice in the address (?date=&start=&end=&court=).
    navigation.reset('/booking', 'date=2027-01-06&start=930');
    window.history.replaceState(null, '', '/booking?date=2027-01-06&start=930');
    new FakeApi().on('POST /auth/refresh', apiError(401, 'UNAUTHORIZED'));
    renderProtected();
    await waitFor(() => {
      expect(navigation.replace).toHaveBeenCalledWith(
        '/login?next=%2Fbooking%3Fdate%3D2027-01-06%26start%3D930',
      );
    });
    window.history.replaceState(null, '', '/');
  });

  it('keeps the query string when the session ends on the page (expired, signed out elsewhere)', async () => {
    navigation.reset('/me/bookings', 'status=PENDING_DEPOSIT&page=2');
    window.history.replaceState(null, '', '/me/bookings?status=PENDING_DEPOSIT&page=2');
    new FakeApi().on('POST /auth/refresh', sessionReply(CUSTOMER));
    renderProtected();
    await screen.findByText('Nội dung riêng');
    act(() => {
      endSession();
    });
    await waitFor(() => {
      expect(navigation.replace).toHaveBeenCalledWith(
        '/login?next=%2Fme%2Fbookings%3Fstatus%3DPENDING_DEPOSIT%26page%3D2',
      );
    });
    window.history.replaceState(null, '', '/');
  });

  it('sends a customer away from staff pages to their home', async () => {
    navigation.reset('/admin');
    new FakeApi().on('POST /auth/refresh', sessionReply(CUSTOMER));
    renderProtected([Role.Staff, Role.Admin]);
    await waitFor(() => {
      expect(navigation.replace).toHaveBeenCalledWith('/');
    });
    expect(screen.queryByText('Nội dung riêng')).not.toBeInTheDocument();
  });

  it('lets staff into staff pages', async () => {
    new FakeApi().on('POST /auth/refresh', sessionReply(STAFF));
    renderProtected([Role.Staff, Role.Admin]);
    expect(await screen.findByText('Nội dung riêng')).toBeInTheDocument();
  });

  it('goes home, not to the login page, after an explicit sign-out', async () => {
    new FakeApi().on('POST /auth/refresh', sessionReply(CUSTOMER));
    renderProtected();
    await screen.findByText('Nội dung riêng');
    act(() => {
      endSession({ signedOut: true });
    });
    await waitFor(() => {
      expect(navigation.replace).toHaveBeenCalledWith('/');
    });
  });

  it('offers a retry when the API is unreachable', async () => {
    const api = new FakeApi().on('POST /auth/refresh', apiError(502, 'API_UNREACHABLE'));
    renderProtected();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Chưa kiểm tra được phiên đăng nhập',
    );

    api.on('POST /auth/refresh', sessionReply(CUSTOMER));
    act(() => {
      screen.getByRole('button', { name: 'Thử lại' }).click();
    });
    expect(await screen.findByText('Nội dung riêng')).toBeInTheDocument();
  });
});
