import { screen, waitFor } from '@testing-library/react';
import { clickButton, typeInto } from '@/test-support/dom';
import { getAccessToken, resetSessionStore, startSession } from '@/lib/auth/session-store';
import { apiError, CUSTOMER, FakeApi, sessionReply } from '@/test-support/fake-api';
import { renderSettled } from '@/test-support/render';
import { ChangePasswordForm } from './change-password-form';

function submit(current: string, next = 'MatKhauMoi2027', confirm = next): void {
  typeInto('Mật khẩu hiện tại', current);
  typeInto('Mật khẩu mới', next);
  typeInto('Nhập lại mật khẩu mới', confirm);
  clickButton('Đổi mật khẩu');
}

describe('ChangePasswordForm', () => {
  beforeEach(() => {
    resetSessionStore();
    startSession({ accessToken: 'token-before', expiresIn: 900, user: CUSTOMER });
  });

  function api(): FakeApi {
    // The provider restores the session on mount; keep the same user.
    return new FakeApi().on('POST /auth/refresh', sessionReply(CUSTOMER));
  }

  it('marks a wrong current password on its field (422, no refresh loop)', async () => {
    const fake = api().on('PATCH /me/password', apiError(422, 'CURRENT_PASSWORD_INCORRECT'));
    await renderSettled(<ChangePasswordForm />);
    submit('Sai-mat-khau-1');

    expect(await screen.findByText('Mật khẩu hiện tại không đúng.')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByLabelText('Mật khẩu hiện tại')).toHaveFocus();
    });
    expect(fake.callsTo('PATCH /me/password')).toHaveLength(1);
  });

  it('continues with the new session and confirms the change', async () => {
    const fake = api().on('PATCH /me/password', sessionReply(CUSTOMER));
    await renderSettled(<ChangePasswordForm />);
    await waitFor(() => {
      expect(fake.callsTo('POST /auth/refresh')).toHaveLength(1);
    });
    const before = getAccessToken();
    submit('Mat-khau-cu-1');

    expect(await screen.findByRole('status')).toHaveTextContent('Đã đổi mật khẩu.');
    expect(fake.callsTo('PATCH /me/password')[0]?.body).toEqual({
      currentPassword: 'Mat-khau-cu-1',
      newPassword: 'MatKhauMoi2027',
    });
    expect(getAccessToken()).not.toBe(before);
    expect(screen.getByLabelText('Mật khẩu mới')).toHaveValue('');
  });

  it('refuses a new password equal to the current one in the browser', async () => {
    const fake = api();
    await renderSettled(<ChangePasswordForm />);
    submit('CauLong2027', 'CauLong2027');
    expect(
      await screen.findByText('Mật khẩu mới phải khác mật khẩu hiện tại.'),
    ).toBeInTheDocument();
    expect(fake.callsTo('PATCH /me/password')).toHaveLength(0);
  });
});
