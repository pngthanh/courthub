import { screen, waitFor } from '@testing-library/react';
import { resetSessionStore } from '@/lib/auth/session-store';
import { clickButton, typeInto } from '@/test-support/dom';
import { ADMIN, apiError, FakeApi, sessionReply } from '@/test-support/fake-api';
import { navigation } from '@/test-support/next-navigation';
import { renderSettled } from '@/test-support/render';
import { CreateStaffForm } from './create-staff-form';

jest.mock('next/navigation', () => jest.requireActual('../../test-support/next-navigation').mock);

const CREATED = {
  id: '22222222-2222-4222-8222-222222222222',
  email: 'moi@example.com',
  fullName: 'Phạm Văn Mới',
  phone: '0912000002',
  role: 'STAFF',
  status: 'ACTIVE',
  createdAt: '2027-01-02T03:00:00.000Z',
  updatedAt: '2027-01-02T03:00:00.000Z',
};

function fill(password = 'NhanVien2027', confirm = password): void {
  typeInto('Họ và tên', '  Phạm   Văn Mới ');
  typeInto('Email đăng nhập', 'Moi@Example.com');
  typeInto('Số điện thoại', '0912000002');
  typeInto('Mật khẩu ban đầu', password);
  typeInto('Nhập lại mật khẩu', confirm);
}

describe('CreateStaffForm', () => {
  beforeEach(() => {
    resetSessionStore();
    navigation.reset('/admin/users/new');
  });

  it('sends exactly the four fields, normalised, and opens the new account', async () => {
    const fake = new FakeApi()
      .on('POST /auth/refresh', sessionReply(ADMIN))
      .on('POST /admin/users', { status: 201, body: CREATED });
    await renderSettled(<CreateStaffForm />);
    fill();
    clickButton('Tạo tài khoản');

    await waitFor(() => {
      expect(navigation.push).toHaveBeenCalledWith(`/admin/users/${CREATED.id}?created=1`);
    });
    expect(fake.callsTo('POST /admin/users')[0]?.body).toEqual({
      fullName: 'Phạm Văn Mới',
      email: 'moi@example.com',
      phone: '0912000002',
      password: 'NhanVien2027',
    });
  });

  it('checks the password rules in the browser first', async () => {
    const fake = new FakeApi().on('POST /auth/refresh', sessionReply(ADMIN));
    await renderSettled(<CreateStaffForm />);
    fill('chuacoso', 'khac');
    clickButton('Tạo tài khoản');
    expect(await screen.findByText('Mật khẩu cần có ít nhất một chữ số.')).toBeInTheDocument();
    expect(screen.getByText('Mật khẩu nhập lại không khớp.')).toBeInTheDocument();
    expect(fake.callsTo('POST /admin/users')).toHaveLength(0);
  });

  it('marks each field already used by another account', async () => {
    new FakeApi()
      .on('POST /auth/refresh', sessionReply(ADMIN))
      .on('POST /admin/users', apiError(409, 'EMAIL_TAKEN', { fields: ['email', 'phone'] }));
    await renderSettled(<CreateStaffForm />);
    fill();
    clickButton('Tạo tài khoản');
    expect(await screen.findByText('Email này đã được đăng ký.')).toBeInTheDocument();
    expect(screen.getByText('Số điện thoại này đã được đăng ký.')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByLabelText('Email đăng nhập')).toHaveFocus();
    });
    expect(navigation.push).not.toHaveBeenCalled();
  });
});
