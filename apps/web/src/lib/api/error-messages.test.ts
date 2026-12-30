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

describe('messages of courts, maintenance, prices and quotes (M5)', () => {
  const GENERIC = getErrorMessage('SOMETHING_NEW');

  it.each([
    'COURT_CODE_TAKEN',
    'COURT_HAS_BOOKINGS',
    'MAINTENANCE_OVERLAP',
    'MAINTENANCE_BOOKING_CONFLICT',
    'MAINTENANCE_IN_PAST',
    'MAINTENANCE_ENDED',
    'HOLIDAY_EXISTS',
    'PRICE_TABLE_INVALID',
    'OUTSIDE_OPENING_HOURS',
    'DURATION_OUT_OF_RANGE',
    'QUOTE_DATE_OUT_OF_RANGE',
  ])('has a specific Vietnamese text for %s', (code) => {
    expect(getErrorMessage(code)).not.toBe(GENERIC);
  });
});

describe('messages of online booking (M6)', () => {
  const GENERIC = getErrorMessage('SOMETHING_NEW');

  // Every code the booking API can answer with (apps/api/src/common/errors/error-code.ts).
  it.each([
    'IDEMPOTENCY_KEY_INVALID',
    'IDEMPOTENCY_KEY_REUSED',
    'BOOKING_SLOT_TAKEN',
    'COURT_UNDER_MAINTENANCE',
    'COURT_NOT_BOOKABLE',
    'PRICE_CHANGED',
    'PENDING_LIMIT_REACHED',
    'BOOKING_TOO_SOON',
    'BOOKING_DATE_OUT_OF_RANGE',
  ])('has a specific Vietnamese text for %s', (code) => {
    expect(getErrorMessage(code)).not.toBe(GENERIC);
  });
});
