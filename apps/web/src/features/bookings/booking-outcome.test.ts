import { ApiError } from '@/lib/api/api-error';
import { BOOKING_QUOTE } from '@/test-support/m6-fixtures';
import { bookingFailureOf, UNSETTLED_MESSAGE } from './booking-outcome';

describe('bookingFailureOf', () => {
  it.each([
    ['a time-out (no ApiError)', new DOMException('signal timed out', 'TimeoutError')],
    ['a network error', new ApiError(0, 'NETWORK_ERROR', 'x')],
    ['an unreachable API', new ApiError(502, 'API_UNREACHABLE', 'x')],
    ['a busy server', new ApiError(503, 'SERVICE_BUSY', 'x')],
    ['an internal error', new ApiError(500, 'INTERNAL_ERROR', 'x')],
    ['an unreadable 201', new ApiError(201, 'UNEXPECTED_RESPONSE', 'x')],
  ])('treats %s as an unknown outcome (retry with the same key)', (_label, error) => {
    expect(bookingFailureOf(error)).toEqual({ kind: 'unknown', message: UNSETTLED_MESSAGE });
  });

  it('reads the new quote of PRICE_CHANGED', () => {
    const failure = bookingFailureOf(
      new ApiError(409, 'PRICE_CHANGED', 'x', 'r', { quote: BOOKING_QUOTE }),
    );
    expect(failure).toMatchObject({
      kind: 'price-changed',
      quote: { totalAmount: 80_000, fingerprint: BOOKING_QUOTE.fingerprint },
    });
    expect(bookingFailureOf(new ApiError(409, 'PRICE_CHANGED', 'x'))).toMatchObject({
      kind: 'price-changed',
      quote: undefined,
    });
  });

  it.each([
    ['BOOKING_SLOT_TAKEN', 'slot-gone'],
    ['COURT_UNDER_MAINTENANCE', 'slot-gone'],
    ['COURT_NOT_BOOKABLE', 'slot-gone'],
    ['BOOKING_TOO_SOON', 'window'],
    ['BOOKING_DATE_OUT_OF_RANGE', 'window'],
    ['ACCOUNT_LOCKED', 'session'],
    ['IDEMPOTENCY_KEY_REUSED', 'refused'],
  ])('classifies %s as %s', (code, kind) => {
    expect(bookingFailureOf(new ApiError(409, code, 'x')).kind).toBe(kind);
  });

  it('names the limit of PENDING_LIMIT_REACHED', () => {
    const failure = bookingFailureOf(
      new ApiError(409, 'PENDING_LIMIT_REACHED', 'x', 'r', { limit: 2 }),
    );
    expect(failure).toMatchObject({ kind: 'limit', limit: 2 });
    expect(failure.message).toContain('2 lượt giữ chỗ');
  });
});
