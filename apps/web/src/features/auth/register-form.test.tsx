import { screen, waitFor } from '@testing-library/react';
import { resetSessionStore } from '@/lib/auth/session-store';
import { clickButton, typeInto } from '@/test-support/dom';
import { apiError, CUSTOMER, FakeApi, sessionReply } from '@/test-support/fake-api';
import { navigation } from '@/test-support/next-navigation';
import { renderSettled } from '@/test-support/render';
import { RegisterForm } from './register-form';

jest.mock('next/navigation', () => jest.requireActual('../../test-support/next-navigation').mock);

function fill(values: Partial<Record<string, string>> = {}): void {
  const all = {
    'Họ và tên': '  Trần   Thị  Bình ',
    Email: 'Binh@Example.com',
    'Số điện thoại': '0987654321',
    'Mật khẩu': 'CauLong2027',
    'Nhập lại mật khẩu': 'CauLong2027',
    ...values,
  };
  for (const [label, value] of Object.entries(all)) {
    if (value !== undefined) {
      typeInto(label, value);
    }
  }
  clickButton('Tạo tài khoản');
}

describe('RegisterForm', () => {
  beforeEach(() => {
    resetSessionStore();
    navigation.reset('/register');
  });

  it('sends exactly the four API fields, normalised, and signs the customer in', async () => {
    const api = new FakeApi()
      .on('POST /auth/refresh', apiError(401, 'UNAUTHORIZED'))
      .on('POST /auth/register', sessionReply(CUSTOMER, 201));
    await renderSettled(<RegisterForm />);
    fill();

    await waitFor(() => {
      expect(navigation.replace).toHaveBeenCalledWith('/');
    });
    expect(api.callsTo('POST /auth/register')[0]?.body).toEqual({
      fullName: 'Trần Thị Bình',
      email: 'binh@example.com',
      phone: '0987654321',
      password: 'CauLong2027',
    });
  });

  it('checks the confirmation and the password rule before sending', async () => {
    const api = new FakeApi().on('POST /auth/refresh', apiError(401, 'UNAUTHORIZED'));
    await renderSettled(<RegisterForm />);
    fill({ 'Mật khẩu': 'chicochu', 'Nhập lại mật khẩu': 'khac' });

    expect(await screen.findByText('Mật khẩu cần có ít nhất một chữ số.')).toBeInTheDocument();
    expect(screen.getByText('Mật khẩu nhập lại không khớp.')).toBeInTheDocument();
    expect(api.callsTo('POST /auth/register')).toHaveLength(0);
  });

  it('marks every taken field returned by the API', async () => {
    new FakeApi()
      .on('POST /auth/refresh', apiError(401, 'UNAUTHORIZED'))
      .on('POST /auth/register', apiError(409, 'EMAIL_TAKEN', { fields: ['email', 'phone'] }));
    await renderSettled(<RegisterForm />);
    fill();

    expect(await screen.findByText('Email này đã được đăng ký.')).toBeInTheDocument();
    expect(screen.getByText('Số điện thoại này đã được đăng ký.')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => {
      expect(screen.getByLabelText('Email')).toHaveFocus();
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
