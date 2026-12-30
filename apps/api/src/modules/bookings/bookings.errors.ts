import { HttpStatus } from '@nestjs/common';
import { ErrorCode } from '../../common/errors/error-code';
import type { ErrorDefinition } from '../../common/errors/error-definition';

export const BookingErrors = {
  idempotencyKeyInvalid: {
    status: HttpStatus.BAD_REQUEST,
    code: ErrorCode.IdempotencyKeyInvalid,
    message: 'Send an Idempotency-Key header of 16–64 letters, digits, - or _ (a UUID works)',
  },
  idempotencyKeyReused: {
    status: HttpStatus.CONFLICT,
    code: ErrorCode.IdempotencyKeyReused,
    message: 'This Idempotency-Key was already used for a different request',
  },
  notCustomer: {
    status: HttpStatus.FORBIDDEN,
    code: ErrorCode.Forbidden,
    message: 'Only an active customer account can book online',
  },
  accountLocked: {
    status: HttpStatus.FORBIDDEN,
    code: ErrorCode.AccountLocked,
    message: 'The account is locked',
  },
  courtNotFound: {
    status: HttpStatus.NOT_FOUND,
    code: ErrorCode.NotFound,
    message: 'Court not found',
  },
  bookingNotFound: {
    status: HttpStatus.NOT_FOUND,
    code: ErrorCode.NotFound,
    message: 'Booking not found',
  },
  courtNotBookable: {
    status: HttpStatus.CONFLICT,
    code: ErrorCode.CourtNotBookable,
    message: 'The court is inactive and takes no booking',
  },
  courtUnderMaintenance: {
    status: HttpStatus.CONFLICT,
    code: ErrorCode.CourtUnderMaintenance,
    message: 'The court is closed for maintenance during this time',
  },
  slotTaken: {
    status: HttpStatus.CONFLICT,
    code: ErrorCode.BookingSlotTaken,
    message: 'Another booking holds the court during this time',
  },
  priceChanged: {
    status: HttpStatus.CONFLICT,
    code: ErrorCode.PriceChanged,
    message: 'The price or the terms changed since the quote; confirm the new quote',
  },
  pendingLimitReached: {
    status: HttpStatus.CONFLICT,
    code: ErrorCode.PendingLimitReached,
    message: 'You already have the maximum number of bookings waiting for a deposit',
  },
  tooSoon: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    code: ErrorCode.BookingTooSoon,
    message: 'The start is in the past or closer than the minimum lead time',
  },
  dateOutOfRange: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    code: ErrorCode.BookingDateOutOfRange,
    message: 'The date is in the past or after the last bookable date',
  },
} as const satisfies Record<string, ErrorDefinition>;
