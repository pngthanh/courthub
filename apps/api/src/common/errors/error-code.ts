/**
 * Machine-readable error codes returned in the `code` field of every error response.
 *
 * The web app translates these codes into Vietnamese messages, so a code must never change
 * once it is published. Business modules add their own codes (BOOKING_CONFLICT, ...) here
 * when they are implemented.
 */
export const ErrorCode = {
  BadRequest: 'BAD_REQUEST',
  ValidationError: 'VALIDATION_ERROR',
  Unauthorized: 'UNAUTHORIZED',
  Forbidden: 'FORBIDDEN',
  NotFound: 'NOT_FOUND',
  Conflict: 'CONFLICT',
  PayloadTooLarge: 'PAYLOAD_TOO_LARGE',
  UnprocessableEntity: 'UNPROCESSABLE_ENTITY',
  RateLimited: 'RATE_LIMITED',
  InternalError: 'INTERNAL_ERROR',
  ServiceUnavailable: 'SERVICE_UNAVAILABLE',
  ServiceBusy: 'SERVICE_BUSY',

  // Authentication and accounts (M3)
  /** 401: wrong email or password (never says which one). */
  InvalidCredentials: 'INVALID_CREDENTIALS',
  /** 401: the access token was issued before a lock, role change or password change. */
  TokenRevoked: 'TOKEN_REVOKED',
  /** 401: a refresh token was used again after it had been rotated or revoked. */
  RefreshTokenReused: 'REFRESH_TOKEN_REUSED',
  /** 403: the account is locked. */
  AccountLocked: 'ACCOUNT_LOCKED',
  /** 403: a cookie endpoint (/auth/*) was called without an allowed Origin header. */
  OriginNotAllowed: 'ORIGIN_NOT_ALLOWED',
  /** 409: another account already uses this email. */
  EmailTaken: 'EMAIL_TAKEN',
  /** 409: another account already uses this phone number. */
  PhoneTaken: 'PHONE_TAKEN',
  /** 422: the current password given when changing it is wrong. */
  CurrentPasswordIncorrect: 'CURRENT_PASSWORD_INCORRECT',

  // User management and facility settings (M4)
  /** 422: the change would leave no active Admin (BR-31). */
  LastAdmin: 'LAST_ADMIN',
  /** 422: an Admin tried to lock their own account or change their own role (BR-31). */
  SelfActionNotAllowed: 'SELF_ACTION_NOT_ALLOWED',
  /** 409: new opening hours would leave future bookings outside them (BR-34). */
  OpeningHoursConflict: 'OPENING_HOURS_CONFLICT',
  /** 422: new opening hours are not fully covered by the price table of every day type (BR-34). */
  PriceTableIncomplete: 'PRICE_TABLE_INCOMPLETE',

  // Courts, maintenance, price table, holidays and price quotes (M5)
  /** 409: another court already uses this code. */
  CourtCodeTaken: 'COURT_CODE_TAKEN',
  /** 409: the court still has bookings that hold it now or later; it cannot be deactivated. */
  CourtHasBookings: 'COURT_HAS_BOOKINGS',
  /** 409: the window overlaps another maintenance of the same court that is not cancelled. */
  MaintenanceOverlap: 'MAINTENANCE_OVERLAP',
  /** 409: bookings hold the court during the window. */
  MaintenanceBookingConflict: 'MAINTENANCE_BOOKING_CONFLICT',
  /** 422: the window starts before the current half-hour. */
  MaintenanceInPast: 'MAINTENANCE_IN_PAST',
  /** 409: the maintenance already ended; it stays in the history as it happened. */
  MaintenanceEnded: 'MAINTENANCE_ENDED',
  /** 409: a holiday already exists on this date. */
  HolidayExists: 'HOLIDAY_EXISTS',
  /** 422: the price table has overlapping bands or amounts out of range for this request. */
  PriceTableInvalid: 'PRICE_TABLE_INVALID',
  /** 422: the requested time is outside the opening hours. */
  OutsideOpeningHours: 'OUTSIDE_OPENING_HOURS',
  /** 422: the requested duration is outside the minimum and maximum booking duration. */
  DurationOutOfRange: 'DURATION_OUT_OF_RANGE',
  /** 422: the date of a price quote is in the past or too far ahead. */
  QuoteDateOutOfRange: 'QUOTE_DATE_OUT_OF_RANGE',

  // Online booking (M6)
  /** 400: the Idempotency-Key header is missing or malformed. */
  IdempotencyKeyInvalid: 'IDEMPOTENCY_KEY_INVALID',
  /** 409: the Idempotency-Key was already used for a different request. */
  IdempotencyKeyReused: 'IDEMPOTENCY_KEY_REUSED',
  /** 409: another booking holds the court during the requested time. */
  BookingSlotTaken: 'BOOKING_SLOT_TAKEN',
  /** 409: the court is closed for maintenance during the requested time. */
  CourtUnderMaintenance: 'COURT_UNDER_MAINTENANCE',
  /** 409: the court is inactive and takes no booking. */
  CourtNotBookable: 'COURT_NOT_BOOKABLE',
  /** 409: the price or the terms changed since the quote; details carry the new quote. */
  PriceChanged: 'PRICE_CHANGED',
  /** 409: the customer already has the maximum number of bookings waiting for a deposit. */
  PendingLimitReached: 'PENDING_LIMIT_REACHED',
  /** 422: the start is in the past or closer than the minimum lead time. */
  BookingTooSoon: 'BOOKING_TOO_SOON',
  /** 422: the date is in the past or after the last bookable date. */
  BookingDateOutOfRange: 'BOOKING_DATE_OUT_OF_RANGE',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/** Code used when a framework exception (not an AppException) reaches the filter. */
export function defaultErrorCodeForStatus(status: number): ErrorCode {
  switch (status) {
    case 400:
      return ErrorCode.BadRequest;
    case 401:
      return ErrorCode.Unauthorized;
    case 403:
      return ErrorCode.Forbidden;
    case 404:
      return ErrorCode.NotFound;
    case 409:
      return ErrorCode.Conflict;
    case 413:
      return ErrorCode.PayloadTooLarge;
    case 422:
      return ErrorCode.UnprocessableEntity;
    case 429:
      return ErrorCode.RateLimited;
    case 503:
      return ErrorCode.ServiceUnavailable;
    default:
      return status >= 500 ? ErrorCode.InternalError : ErrorCode.BadRequest;
  }
}
