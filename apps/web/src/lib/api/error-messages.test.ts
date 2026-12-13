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
