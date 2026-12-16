import { fireEvent, screen, waitFor } from '@testing-library/react';
import { openMenu } from '@/test-support/dom';
import { getAccessToken, resetSessionStore } from '@/lib/auth/session-store';
import { apiError, CUSTOMER, FakeApi, sessionReply, STAFF } from '@/test-support/fake-api';
import { navigation } from '@/test-support/next-navigation';
import { renderSettled } from '@/test-support/render';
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
