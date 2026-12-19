import { getErrorMessage } from './error-messages';

describe('getErrorMessage', () => {
  it('returns the Vietnamese message of a known code', () => {
    expect(getErrorMessage('SERVICE_BUSY')).toBe('Hệ thống đang bận xử lý. Vui lòng thử lại.');
  });

  it('covers the client-side codes', () => {
    expect(getErrorMessage('NETWORK_ERROR')).toMatch(/kết nối mạng/);
    expect(getErrorMessage('API_UNREACHABLE')).toMatch(/không phản hồi/);
    expect(getErrorMessage('UNEXPECTED_RESPONSE')).toMatch(/không hợp lệ/);
    expect(getErrorMessage('UNKNOWN_ERROR')).toBe(
      'Đã xảy ra lỗi không mong muốn. Vui lòng thử lại sau.',
    );
  });

  it('falls back to a generic message for an unknown code', () => {
    expect(getErrorMessage('SOMETHING_NEW')).toBe(
      'Đã xảy ra lỗi không mong muốn. Vui lòng thử lại sau.',
    );
  });
});

describe('messages of user management and settings (M4)', () => {
  it.each([
    ['LAST_ADMIN', /ít nhất một quản trị viên/],
    ['SELF_ACTION_NOT_ALLOWED', /chính mình/],
    ['OPENING_HOURS_CONFLICT', /lịch đặt/],
    ['PRICE_TABLE_INCOMPLETE', /bảng giá/i],
  ])('has a specific text for %s', (code, text) => {
    expect(getErrorMessage(code)).toMatch(text);
  });
});
