import { fireEvent, screen, waitFor } from '@testing-library/react';
import { resetSessionStore } from '@/lib/auth/session-store';
import { clickButton, typeInto } from '@/test-support/dom';
import {
  apiError,
  CUSTOMER,
  deferredReply,
  FakeApi,
  sessionReply,
  STAFF,
} from '@/test-support/fake-api';
import { navigation } from '@/test-support/next-navigation';
import { renderSettled } from '@/test-support/render';
import { LoginForm } from './login-form';

jest.mock('next/navigation', () => jest.requireActual('../../test-support/next-navigation').mock);

function anonymousApi(): FakeApi {
  return new FakeApi().on('POST /auth/refresh', apiError(401, 'UNAUTHORIZED'));
}

function fillAndSubmit(email: string, password: string): void {
  typeInto('Email', email);
  typeInto('Mật khẩu', password);
  clickButton('Đăng nhập');
}

describe('LoginForm', () => {
  beforeEach(() => {
    resetSessionStore();
    navigation.reset('/login');
  });

  it('validates in the browser before calling the API', async () => {
    const api = anonymousApi();
    await renderSettled(<LoginForm />);
    clickButton('Đăng nhập');

    expect(await screen.findByText('Vui lòng nhập email.')).toBeInTheDocument();
    expect(screen.getByText('Vui lòng nhập mật khẩu.')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(api.callsTo('POST /auth/login')).toHaveLength(0);
  });

  it('signs in with the normalised email and goes to the role home', async () => {
    const api = anonymousApi().on('POST /auth/login', sessionReply(STAFF));
    await renderSettled(<LoginForm />);
    fillAndSubmit('  Staff@Example.com ', 'Mat-khau-1');

    await waitFor(() => {
      expect(navigation.replace).toHaveBeenCalledWith('/admin');
    });
    expect(api.callsTo('POST /auth/login')[0]?.body).toEqual({
      email: 'staff@example.com',
      password: 'Mat-khau-1',
    });
  });

  it('returns to a safe ?next= page after signing in', async () => {
    navigation.reset('/login', 'next=%2Faccount');
    anonymousApi().on('POST /auth/login', sessionReply(CUSTOMER));
    await renderSettled(<LoginForm />);
    expect(screen.getByText('Vui lòng đăng nhập để tiếp tục.')).toBeInTheDocument();
    fillAndSubmit('an@example.com', 'Mat-khau-1');

    await waitFor(() => {
      expect(navigation.replace).toHaveBeenCalledWith('/account');
    });
  });

  it('ignores a ?next= that leads to another site', async () => {
    navigation.reset('/login', 'next=%2F%2Fevil.example');
    anonymousApi().on('POST /auth/login', sessionReply(CUSTOMER));
    await renderSettled(<LoginForm />);
    fillAndSubmit('an@example.com', 'Mat-khau-1');

    await waitFor(() => {
      expect(navigation.replace).toHaveBeenCalledWith('/');
    });
  });

  it('shows a Vietnamese message for wrong credentials and clears the password', async () => {
    anonymousApi().on('POST /auth/login', apiError(401, 'INVALID_CREDENTIALS'));
    await renderSettled(<LoginForm />);
    fillAndSubmit('an@example.com', 'Sai-mat-khau-1');

    expect(await screen.findByRole('alert')).toHaveTextContent('Email hoặc mật khẩu không đúng.');
    expect(screen.getByLabelText('Mật khẩu')).toHaveValue('');
    await waitFor(() => {
      expect(screen.getByLabelText('Mật khẩu')).toHaveFocus();
    });
    expect(navigation.replace).not.toHaveBeenCalled();
  });

  it.each([
    ['ACCOUNT_LOCKED', 403, 'Tài khoản đã bị khóa'],
    ['RATE_LIMITED', 429, 'Bạn thao tác quá nhanh'],
  ])('explains %s', async (code, status, text) => {
    anonymousApi().on('POST /auth/login', apiError(status, code));
    await renderSettled(<LoginForm />);
    fillAndSubmit('an@example.com', 'Mat-khau-1');
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
  });

  it('disables the form while signing in, so it cannot be sent twice', async () => {
    const reply = deferredReply();
    const api = anonymousApi().on('POST /auth/login', () => reply.promise);
    await renderSettled(<LoginForm />);
    fillAndSubmit('an@example.com', 'Mat-khau-1');

    const busy = await screen.findByRole('button', { name: 'Đang đăng nhập…' });
    expect(busy).toBeDisabled();
    expect(screen.getByLabelText('Email')).toBeDisabled();
    fireEvent.click(busy);
    reply.resolve(sessionReply());
    await waitFor(() => {
      expect(navigation.replace).toHaveBeenCalledWith('/');
    });
    expect(api.callsTo('POST /auth/login')).toHaveLength(1);
  });

  it('continues at once when the session is restored on load', async () => {
    navigation.reset('/login', 'next=%2Fadmin');
    new FakeApi().on('POST /auth/refresh', sessionReply(CUSTOMER));
    await renderSettled(<LoginForm />);
    // A customer may not open /admin, so the role home is used instead.
    await waitFor(() => {
      expect(navigation.replace).toHaveBeenCalledWith('/');
    });
  });

  it('can show the typed password with a labelled toggle', async () => {
    anonymousApi();
    await renderSettled(<LoginForm />);
    typeInto('Mật khẩu', 'abc');
    const toggle = screen.getByRole('button', { name: 'Hiện mật khẩu' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(toggle);
    expect(screen.getByLabelText('Mật khẩu')).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Ẩn mật khẩu' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });
});
