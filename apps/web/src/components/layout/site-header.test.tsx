import { fireEvent, screen, waitFor } from '@testing-library/react';
import { openMenu } from '@/test-support/dom';
import { intentOf, keyForIntent } from '@/features/bookings/booking-intent';
import { getAccessToken, resetSessionStore } from '@/lib/auth/session-store';
import {
  apiError,
  CUSTOMER,
  deferredReply,
  FakeApi,
  sessionReply,
  STAFF,
} from '@/test-support/fake-api';
import { navigation } from '@/test-support/next-navigation';
import { renderSettled, renderWithProviders } from '@/test-support/render';
import { SiteHeader } from './site-header';

jest.mock('next/navigation', () => jest.requireActual('../../test-support/next-navigation').mock);

describe('SiteHeader', () => {
  beforeEach(() => {
    resetSessionStore();
    navigation.reset('/');
  });

  it('offers sign-in and sign-up to visitors', async () => {
    new FakeApi().on('POST /auth/refresh', apiError(401, 'UNAUTHORIZED'));
    await renderSettled(<SiteHeader />);
    expect(await screen.findByRole('link', { name: 'Đăng nhập' })).toHaveAttribute(
      'href',
      '/login',
    );
    expect(screen.getByRole('link', { name: 'Đăng ký' })).toHaveAttribute('href', '/register');
  });

  it('shows no customer link until the role is known, so staff never see one', async () => {
    const session = deferredReply();
    new FakeApi().on('POST /auth/refresh', () => session.promise);
    renderWithProviders(<SiteHeader />);
    expect(screen.getByText('Đang kiểm tra phiên đăng nhập…')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Xem giá' })).not.toBeInTheDocument();
    session.resolve(sessionReply(STAFF));
    expect(
      await screen.findByRole('button', { name: 'Tài khoản của Lê Thị Nhân' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Xem giá' })).not.toBeInTheDocument();
  });

  it('shows the account menu of a customer without the admin entry', async () => {
    new FakeApi().on('POST /auth/refresh', sessionReply(CUSTOMER));
    await renderSettled(<SiteHeader />);
    await screen.findByRole('button', { name: 'Tài khoản của Nguyễn Văn An' });
    openMenu('Tài khoản của Nguyễn Văn An');

    expect(await screen.findByRole('menuitem', { name: 'Tài khoản của tôi' })).toHaveAttribute(
      'href',
      '/account',
    );
    expect(screen.queryByRole('menuitem', { name: 'Khu vực quản trị' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Quản trị' })).not.toBeInTheDocument();
    expect(screen.getByText('Khách hàng')).toBeInTheDocument();
    // Online booking (M6): booking in the bar, the customer's bookings in the menu.
    expect(screen.getByRole('menuitem', { name: 'Lịch đặt của tôi' })).toHaveAttribute(
      'href',
      '/me/bookings',
    );
  });

  it('links customers and visitors to booking, not staff', async () => {
    new FakeApi().on('POST /auth/refresh', sessionReply(CUSTOMER));
    const view = await renderSettled(<SiteHeader />);
    expect(await screen.findByRole('link', { name: 'Đặt sân' })).toHaveAttribute(
      'href',
      '/booking',
    );
    view.unmount();

    resetSessionStore();
    new FakeApi().on('POST /auth/refresh', sessionReply(STAFF));
    await renderSettled(<SiteHeader />);
    await screen.findByRole('link', { name: 'Quản trị' });
    expect(screen.queryByRole('link', { name: 'Đặt sân' })).not.toBeInTheDocument();
    openMenu('Tài khoản của Lê Thị Nhân');
    await screen.findByRole('menuitem', { name: 'Khu vực quản trị' });
    expect(screen.queryByRole('menuitem', { name: 'Lịch đặt của tôi' })).not.toBeInTheDocument();
  });

  it('gives staff the way to the admin area', async () => {
    new FakeApi().on('POST /auth/refresh', sessionReply(STAFF));
    await renderSettled(<SiteHeader />);
    expect(await screen.findByRole('link', { name: 'Quản trị' })).toHaveAttribute('href', '/admin');
    openMenu('Tài khoản của Lê Thị Nhân');
    expect(await screen.findByRole('menuitem', { name: 'Khu vực quản trị' })).toBeInTheDocument();
  });

  it('signs out: calls the API, forgets the token and shows the sign-in links', async () => {
    const api = new FakeApi()
      .on('POST /auth/refresh', sessionReply(CUSTOMER))
      .on('POST /auth/logout', { status: 204 });
    await renderSettled(<SiteHeader />);
    await screen.findByRole('button', { name: 'Tài khoản của Nguyễn Văn An' });
    openMenu('Tài khoản của Nguyễn Văn An');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Đăng xuất' }));

    expect(await screen.findByRole('link', { name: 'Đăng nhập' })).toBeInTheDocument();
    expect(api.callsTo('POST /auth/logout')).toHaveLength(1);
    expect(getAccessToken()).toBeNull();
  });

  it('signing out forgets the booking keys kept in this tab', async () => {
    new FakeApi()
      .on('POST /auth/refresh', sessionReply(CUSTOMER))
      .on('POST /auth/logout', { status: 204 });
    keyForIntent(
      CUSTOMER.id,
      intentOf({
        courtId: '2b2b2b2b-2b2b-4b2b-8b2b-2b2b2b2b2b2b',
        date: '2027-01-06',
        startTime: '15:30',
        endTime: '16:30',
        expectedFingerprint: 'a'.repeat(64),
      }),
    );
    expect(window.sessionStorage.length).toBe(1);
    await renderSettled(<SiteHeader />);
    await screen.findByRole('button', { name: 'Tài khoản của Nguyễn Văn An' });
    openMenu('Tài khoản của Nguyễn Văn An');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Đăng xuất' }));
    await screen.findByRole('link', { name: 'Đăng nhập' });
    expect(window.sessionStorage.length).toBe(0);
  });

  it('signs out locally even when the API cannot be reached', async () => {
    new FakeApi()
      .on('POST /auth/refresh', sessionReply(CUSTOMER))
      .on('POST /auth/logout', apiError(502, 'API_UNREACHABLE'));
    await renderSettled(<SiteHeader />);
    await screen.findByRole('button', { name: 'Tài khoản của Nguyễn Văn An' });
    openMenu('Tài khoản của Nguyễn Văn An');
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Đăng xuất' }));
    await waitFor(() => {
      expect(getAccessToken()).toBeNull();
    });
  });
});
