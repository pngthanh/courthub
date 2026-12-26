import { screen, within } from '@testing-library/react';
import { resetSessionStore } from '@/lib/auth/session-store';
import { ADMIN, FakeApi, sessionReply, STAFF } from '@/test-support/fake-api';
import { navigation } from '@/test-support/next-navigation';
import { renderSettled } from '@/test-support/render';
import { AdminNav } from './admin-nav';

jest.mock('next/navigation', () => jest.requireActual('../../test-support/next-navigation').mock);

function links(): string[] {
  const nav = screen.getByRole('navigation', { name: 'Quản trị' });
  return within(nav)
    .getAllByRole('link')
    .map((link) => link.textContent);
}

describe('AdminNav', () => {
  beforeEach(() => {
    resetSessionStore();
  });

  it('shows admins every page of the admin area and marks the current one', async () => {
    navigation.reset('/admin/users/123');
    new FakeApi().on('POST /auth/refresh', sessionReply(ADMIN));
    await renderSettled(<AdminNav />);
    expect(links()).toEqual([
      'Tổng quan',
      'Sân',
      'Bảo trì',
      'Bảng giá',
      'Ngày lễ',
      'Xem giá',
      'Người dùng',
      'Tra cứu khách hàng',
      'Cấu hình cơ sở',
    ]);
    expect(screen.getByRole('link', { name: 'Người dùng' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'Tổng quan' })).not.toHaveAttribute('aria-current');
  });

  it('hides user management, settings, prices and holidays from staff', async () => {
    navigation.reset('/admin');
    new FakeApi().on('POST /auth/refresh', sessionReply(STAFF));
    await renderSettled(<AdminNav />);
    expect(links()).toEqual(['Tổng quan', 'Sân', 'Bảo trì', 'Xem giá', 'Tra cứu khách hàng']);
  });

  it('marks a court page as part of the courts section', async () => {
    navigation.reset('/admin/courts/8b3c4d5e-0d6b-4c55-9a64-0b1f3f0a2b13');
    new FakeApi().on('POST /auth/refresh', sessionReply(STAFF));
    await renderSettled(<AdminNav />);
    expect(screen.getByRole('link', { name: 'Sân' })).toHaveAttribute('aria-current', 'page');
  });
});
