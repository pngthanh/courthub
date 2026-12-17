import { ApiError } from '@/lib/api/api-error';
import { applyServerErrors } from './server-errors';

type Fields = { email: string; phone: string; currentPassword: string };

function run(error: unknown, extra: Partial<Parameters<typeof applyServerErrors<Fields>>[1]> = {}) {
  const setError = jest.fn();
  const result = applyServerErrors<Fields>(error, {
    setError,
    fields: ['email', 'phone', 'currentPassword'],
    ...extra,
  });
  return { setError, message: result.formMessage, firstField: result.firstField };
}

describe('applyServerErrors', () => {
  it('marks every taken field with its own text and shows no form message', () => {
    const { setError, message, firstField } = run(
      new ApiError(409, 'EMAIL_TAKEN', 'taken', 'r', { fields: ['email', 'phone'] }),
    );
    expect(message).toBeUndefined();
    expect(firstField).toBe('email');
    expect(setError).toHaveBeenCalledWith('email', {
      type: 'server',
      message: 'Email này đã được đăng ký.',
    });
    expect(setError).toHaveBeenCalledWith('phone', {
      type: 'server',
      message: 'Số điện thoại này đã được đăng ký.',
    });
  });

  it('marks fields named by VALIDATION_ERROR and also returns the form message', () => {
    const { setError, message } = run(
      new ApiError(400, 'VALIDATION_ERROR', 'bad', 'r', [
        { field: 'phone', messages: ['x'] },
        { field: 'role', messages: ['y'] },
      ]),
    );
    expect(message).toBe('Thông tin chưa hợp lệ. Vui lòng kiểm tra các trường được đánh dấu.');
    expect(setError).toHaveBeenCalledTimes(1);
    expect(setError).toHaveBeenCalledWith('phone', {
      type: 'server',
      message: 'Giá trị chưa hợp lệ.',
    });
  });

  it('puts a code that concerns one field under that field', () => {
    const { setError, message, firstField } = run(
      new ApiError(422, 'CURRENT_PASSWORD_INCORRECT', 'wrong'),
      { codeFields: { CURRENT_PASSWORD_INCORRECT: 'currentPassword' } },
    );
    expect(message).toBeUndefined();
    expect(firstField).toBe('currentPassword');
    expect(setError).toHaveBeenCalledWith('currentPassword', {
      type: 'server',
      message: 'Mật khẩu hiện tại không đúng.',
    });
  });

  it.each([
    [new ApiError(401, 'INVALID_CREDENTIALS', 'x'), 'Email hoặc mật khẩu không đúng.'],
    [
      new ApiError(429, 'RATE_LIMITED', 'x'),
      'Bạn thao tác quá nhanh. Vui lòng đợi một chút rồi thử lại.',
    ],
    [
      new ApiError(0, 'NETWORK_ERROR', 'x'),
      'Không kết nối được tới máy chủ. Vui lòng kiểm tra kết nối mạng và thử lại.',
    ],
    [new Error('bug'), 'Đã xảy ra lỗi không mong muốn. Vui lòng thử lại sau.'],
  ])('returns a Vietnamese form message for %p', (error, expected) => {
    expect(run(error).message).toBe(expected);
  });

  it('never shows the English message of the API', () => {
    const { message } = run(new ApiError(403, 'ACCOUNT_LOCKED', 'The account is locked'));
    expect(message).not.toContain('locked');
  });
});
