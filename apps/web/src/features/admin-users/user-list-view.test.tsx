import { fireEvent, screen, waitFor } from '@testing-library/react';
import { resetSessionStore } from '@/lib/auth/session-store';
import { clickButton, typeInto } from '@/test-support/dom';
import { ADMIN, apiError, FakeApi, sessionReply } from '@/test-support/fake-api';
import { navigation } from '@/test-support/next-navigation';
import { renderSettled } from '@/test-support/render';
import { UserListView } from './user-list-view';

jest.mock('next/navigation', () => jest.requireActual('../../test-support/next-navigation').mock);

const STAFF_ROW = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'nhanvien@example.com',
  fullName: 'Lê Thị Nhân',
  phone: '0912000001',
  role: 'STAFF',
  status: 'LOCKED',
  createdAt: '2027-01-02T03:00:00.000Z',
  updatedAt: '2027-01-03T03:00:00.000Z',
};

function page(items: object[], pagination: object = {}) {
  return {
    status: 200,
    body: {
      items,
      pagination: {
        page: 1,
        pageSize: 20,
        totalItems: items.length,
        totalPages: items.length > 0 ? 1 : 0,
        ...pagination,
      },
    },
  };
}

function api(): FakeApi {
  return new FakeApi().on('POST /auth/refresh', sessionReply(ADMIN));
}

describe('UserListView', () => {
  beforeEach(() => {
    resetSessionStore();
    navigation.reset('/admin/users');
  });

  it('lists accounts with role and status as text, linking to each account', async () => {
    const fake = api().on('GET /admin/users', page([STAFF_ROW]));
    await renderSettled(<UserListView />);

    expect(await screen.findByRole('status', { name: '' })).toHaveTextContent(
      'Tìm thấy 1 tài khoản.',
    );
    const table = screen.getByRole('table', { name: 'Danh sách người dùng' });
    expect(table).toHaveTextContent('nhanvien@example.com');
    expect(table).toHaveTextContent('Nhân viên');
    expect(table).toHaveTextContent('Đã khóa');
    expect(screen.getAllByRole('link', { name: /Lê Thị Nhân/ })[0]).toHaveAttribute(
      'href',
      `/admin/users/${STAFF_ROW.id}`,
    );
    expect(fake.callsTo('GET /admin/users?page=1&pageSize=20')).toHaveLength(1);
  });

  it('sends the filters of the address and offers to clear them', async () => {
    navigation.reset('/admin/users', 'q=nh%C3%A2n&role=STAFF&status=LOCKED&page=2');
    const fake = api().on('GET /admin/users', page([], { page: 2, totalItems: 0, totalPages: 0 }));
    await renderSettled(<UserListView />);

    await waitFor(() => {
      expect(fake.calls.some((call) => call.path.startsWith('/admin/users?'))).toBe(true);
    });
    const call = fake.calls.find((entry) => entry.path.startsWith('/admin/users?'));
    expect(call?.path).toBe('/admin/users?q=nh%C3%A2n&role=STAFF&status=LOCKED&page=2&pageSize=20');
    expect(screen.getByLabelText('Tìm kiếm')).toHaveValue('nhân');
    expect(screen.getByLabelText('Vai trò')).toHaveValue('STAFF');
    expect(await screen.findByText('Không có tài khoản nào khớp với bộ lọc.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Xóa bộ lọc' })).toHaveAttribute(
      'href',
      '/admin/users',
    );
  });

  it('goes to page 1 of the new list when a filter changes or a search is sent', async () => {
    api().on('GET /admin/users', page([STAFF_ROW], { page: 1, totalItems: 30, totalPages: 2 }));
    navigation.reset('/admin/users', 'page=1');
    await renderSettled(<UserListView />);
    await screen.findByText('Tìm thấy 30 tài khoản.');

    fireEvent.change(screen.getByLabelText('Trạng thái'), { target: { value: 'ACTIVE' } });
    expect(navigation.push).toHaveBeenLastCalledWith('/admin/users?status=ACTIVE');

    typeInto('Tìm kiếm', '  0912 ');
    clickButton('Tìm');
    expect(navigation.push).toHaveBeenLastCalledWith('/admin/users?q=0912');

    expect(screen.getByRole('link', { name: 'Trang sau' })).toHaveAttribute(
      'href',
      '/admin/users?page=2',
    );
    expect(screen.getByRole('button', { name: 'Trang trước' })).toBeDisabled();
  });

  it('says when there is no account yet', async () => {
    api().on('GET /admin/users', page([]));
    await renderSettled(<UserListView />);
    expect(await screen.findByText('Chưa có tài khoản nào.')).toBeInTheDocument();
  });

  it('shows a Vietnamese error with a retry button', async () => {
    let fail = true;
    const fake = api().on('GET /admin/users', () =>
      fail ? apiError(503, 'SERVICE_BUSY') : page([STAFF_ROW]),
    );
    await renderSettled(<UserListView />);
    expect(
      await screen.findByText('Hệ thống đang bận xử lý. Vui lòng thử lại.'),
    ).toBeInTheDocument();
    fail = false;
    clickButton('Thử lại');
    expect(await screen.findByText('Tìm thấy 1 tài khoản.')).toBeInTheDocument();
    expect(fake.callsTo('GET /admin/users?page=1&pageSize=20').length).toBeGreaterThanOrEqual(2);
  });
});
