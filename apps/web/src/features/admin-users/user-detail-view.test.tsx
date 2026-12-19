import { screen, waitFor, within } from '@testing-library/react';
import { fireEvent } from '@testing-library/react';
import { resetSessionStore } from '@/lib/auth/session-store';
import { clickButton } from '@/test-support/dom';
import { ADMIN, apiError, FakeApi, sessionReply } from '@/test-support/fake-api';
import { navigation } from '@/test-support/next-navigation';
import { renderSettled } from '@/test-support/render';
import { UserDetailView } from './user-detail-view';

jest.mock('next/navigation', () => jest.requireActual('../../test-support/next-navigation').mock);

const ID = '11111111-1111-4111-8111-111111111111';
const STAFF_USER = {
  id: ID,
  email: 'nhanvien@example.com',
  fullName: 'Lê Thị Nhân',
  phone: '0912000001',
  role: 'STAFF',
  status: 'ACTIVE',
  createdAt: '2027-01-02T03:00:00.000Z',
  updatedAt: '2027-01-03T03:00:00.000Z',
};

function api(user: object = STAFF_USER): FakeApi {
  return new FakeApi()
    .on('POST /auth/refresh', sessionReply(ADMIN))
    .on(`GET /admin/users/${ID}`, { status: 200, body: user });
}

describe('UserDetailView', () => {
  beforeEach(() => {
    resetSessionStore();
    navigation.reset(`/admin/users/${ID}`);
  });

  it('locks the account only after confirmation and says what happened', async () => {
    const fake = api().on(`PATCH /admin/users/${ID}/status`, {
      status: 200,
      body: { ...STAFF_USER, status: 'LOCKED' },
    });
    await renderSettled(<UserDetailView id={ID} />);
    await screen.findByRole('heading', { name: 'Lê Thị Nhân' });

    clickButton('Khóa tài khoản');
    const dialog = await screen.findByRole('alertdialog', { name: 'Khóa tài khoản Lê Thị Nhân?' });
    expect(dialog).toHaveTextContent('đăng xuất khỏi mọi thiết bị');
    expect(fake.callsTo(`PATCH /admin/users/${ID}/status`)).toHaveLength(0);

    fireEvent.click(within(dialog).getByRole('button', { name: 'Khóa tài khoản' }));
    expect(
      await screen.findByText('Đã khóa tài khoản. Mọi phiên đăng nhập của tài khoản đã kết thúc.'),
    ).toBeInTheDocument();
    expect(fake.callsTo(`PATCH /admin/users/${ID}/status`)[0]?.body).toEqual({ status: 'LOCKED' });
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Mở khóa tài khoản' })).toBeInTheDocument();
  });

  it('sends nothing when the confirmation is cancelled', async () => {
    const fake = api();
    await renderSettled(<UserDetailView id={ID} />);
    await screen.findByRole('heading', { name: 'Lê Thị Nhân' });
    clickButton('Khóa tài khoản');
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
    expect(fake.calls.filter((call) => call.method === 'PATCH')).toHaveLength(0);
  });

  it('changes the role after confirmation; the button waits for a different role', async () => {
    const fake = api().on(`PATCH /admin/users/${ID}/role`, {
      status: 200,
      body: { ...STAFF_USER, role: 'ADMIN' },
    });
    await renderSettled(<UserDetailView id={ID} />);
    await screen.findByRole('heading', { name: 'Lê Thị Nhân' });
    expect(screen.getByRole('button', { name: 'Đổi vai trò' })).toBeDisabled();

    fireEvent.change(screen.getByLabelText('Vai trò'), { target: { value: 'ADMIN' } });
    clickButton('Đổi vai trò');
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Đổi vai trò của Lê Thị Nhân thành Quản trị viên?',
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đổi vai trò' }));
    expect(await screen.findByText('Đã đổi vai trò thành Quản trị viên.')).toBeInTheDocument();
    expect(fake.callsTo(`PATCH /admin/users/${ID}/role`)[0]?.body).toEqual({ role: 'ADMIN' });
  });

  it('keeps the dialog open with the reason when the last Admin would be removed', async () => {
    api({ ...STAFF_USER, role: 'ADMIN' }).on(
      `PATCH /admin/users/${ID}/role`,
      apiError(422, 'LAST_ADMIN'),
    );
    await renderSettled(<UserDetailView id={ID} />);
    await screen.findByRole('heading', { name: 'Lê Thị Nhân' });
    fireEvent.change(screen.getByLabelText('Vai trò'), { target: { value: 'STAFF' } });
    clickButton('Đổi vai trò');
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Đổi vai trò' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'phải luôn còn ít nhất một quản trị viên',
    );
  });

  it('offers no action on the Admin\u2019s own account', async () => {
    new FakeApi().on('POST /auth/refresh', sessionReply(ADMIN)).on(`GET /admin/users/${ADMIN.id}`, {
      status: 200,
      body: { ...STAFF_USER, ...ADMIN, status: 'ACTIVE', updatedAt: STAFF_USER.updatedAt },
    });
    await renderSettled(<UserDetailView id={ADMIN.id} />);
    expect(await screen.findByText(/Đây là tài khoản của bạn/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Khóa tài khoản' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Vai trò')).not.toBeInTheDocument();
  });

  it('says plainly when the account does not exist', async () => {
    new FakeApi()
      .on('POST /auth/refresh', sessionReply(ADMIN))
      .on(`GET /admin/users/${ID}`, apiError(404, 'NOT_FOUND'));
    await renderSettled(<UserDetailView id={ID} />);
    expect(await screen.findByText('Không tìm thấy tài khoản')).toBeInTheDocument();
  });

  it('confirms a newly created staff account', async () => {
    navigation.reset(`/admin/users/${ID}`, 'created=1');
    api();
    await renderSettled(<UserDetailView id={ID} />);
    expect(await screen.findByText(/Đã tạo tài khoản nhân viên/)).toBeInTheDocument();
  });
});
