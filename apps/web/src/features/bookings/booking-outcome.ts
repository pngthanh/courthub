import { ApiError, ClientErrorCode } from '@/lib/api/api-error';
import { getErrorMessage } from '@/lib/api/error-messages';
import { type BookingQuote, changedQuoteOf } from './bookings-api';

/**
 * What a failed POST /bookings means for the page, and whether the server may have made the
 * booking anyway:
 *
 * - `unknown`: no final answer (timeout, network, server busy or failing). The booking may exist;
 *   the retry sends the same Idempotency-Key, so it returns that booking instead of a second one.
 * - every other kind is a final refusal: the server rolled everything back, the key included.
 */
export type BookingFailure =
  | { kind: 'unknown'; message: string }
  | { kind: 'price-changed'; quote: BookingQuote | undefined; message: string }
  | { kind: 'slot-gone'; message: string }
  | { kind: 'window'; message: string }
  | { kind: 'limit'; limit: number | undefined; message: string }
  | { kind: 'session'; message: string }
  | { kind: 'refused'; message: string };

/** No answer that settles the request: the same key must be sent again. */
const UNSETTLED_CODES: readonly string[] = [
  ClientErrorCode.NetworkError,
  ClientErrorCode.ApiUnreachable,
  ClientErrorCode.UnexpectedResponse,
  'SERVICE_BUSY',
  'SERVICE_UNAVAILABLE',
  'INTERNAL_ERROR',
  'RATE_LIMITED',
];

const SLOT_GONE_CODES: readonly string[] = [
  'BOOKING_SLOT_TAKEN',
  'COURT_UNDER_MAINTENANCE',
  'COURT_NOT_BOOKABLE',
  'NOT_FOUND',
];

const WINDOW_CODES: readonly string[] = [
  'BOOKING_TOO_SOON',
  'BOOKING_DATE_OUT_OF_RANGE',
  'OUTSIDE_OPENING_HOURS',
  'DURATION_OUT_OF_RANGE',
];

const SESSION_CODES: readonly string[] = [
  'UNAUTHORIZED',
  'TOKEN_REVOKED',
  'ACCOUNT_LOCKED',
  'FORBIDDEN',
];

export const UNSETTLED_MESSAGE =
  'Chưa nhận được kết quả từ máy chủ nên chưa biết sân đã được giữ hay chưa. Bấm “Thử lại”: nếu lượt đặt đã được tạo, hệ thống trả về đúng lượt đó và không tạo thêm.';

function limitOf(details: unknown): number | undefined {
  if (typeof details === 'object' && details !== null && 'limit' in details) {
    const { limit } = details;
    return typeof limit === 'number' ? limit : undefined;
  }
  return undefined;
}

export function bookingFailureOf(error: unknown): BookingFailure {
  // Not an ApiError: the request was cut by its time limit (or the page) before any answer.
  if (!(error instanceof ApiError)) {
    return { kind: 'unknown', message: UNSETTLED_MESSAGE };
  }
  const message = getErrorMessage(error.code);
  if (UNSETTLED_CODES.includes(error.code) || error.status >= 500) {
    return { kind: 'unknown', message: UNSETTLED_MESSAGE };
  }
  if (error.code === 'PRICE_CHANGED') {
    return { kind: 'price-changed', quote: changedQuoteOf(error.details), message };
  }
  if (SLOT_GONE_CODES.includes(error.code)) {
    return { kind: 'slot-gone', message };
  }
  if (WINDOW_CODES.includes(error.code)) {
    return { kind: 'window', message };
  }
  if (error.code === 'PENDING_LIMIT_REACHED') {
    const limit = limitOf(error.details);
    return {
      kind: 'limit',
      limit,
      message:
        limit === undefined
          ? message
          : `Bạn đang có ${limit} lượt giữ chỗ chờ đặt cọc, là mức tối đa. Hãy đợi các lượt đó được đặt cọc hoặc hết hạn rồi đặt tiếp.`,
    };
  }
  if (SESSION_CODES.includes(error.code)) {
    return { kind: 'session', message };
  }
  return { kind: 'refused', message };
}
