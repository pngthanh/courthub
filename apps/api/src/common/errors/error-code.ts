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
