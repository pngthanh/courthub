import { HttpStatus } from '@nestjs/common';
import type { ErrorDefinition } from '../../common/errors/error-definition';
import { ErrorCode } from '../../common/errors/error-code';

export const PricingErrors = {
  priceTableChanged: {
    status: HttpStatus.CONFLICT,
    code: ErrorCode.Conflict,
    message: 'The price list was changed by someone else after you loaded it',
  },
  priceTableIncomplete: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    code: ErrorCode.PriceTableIncomplete,
    message: 'The price list does not cover the opening hours',
  },
  priceTableInvalid: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    code: ErrorCode.PriceTableInvalid,
    message: 'The price list cannot price this time',
  },
  settingsMissing: {
    status: HttpStatus.NOT_FOUND,
    code: ErrorCode.NotFound,
    message: 'Facility settings do not exist yet; run the database seed',
  },
  holidayNotFound: {
    status: HttpStatus.NOT_FOUND,
    code: ErrorCode.NotFound,
    message: 'Holiday not found',
  },
  holidayExists: {
    status: HttpStatus.CONFLICT,
    code: ErrorCode.HolidayExists,
    message: 'A holiday already exists on this date',
  },
  outsideOpeningHours: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    code: ErrorCode.OutsideOpeningHours,
    message: 'The time is outside the opening hours',
  },
  durationOutOfRange: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    code: ErrorCode.DurationOutOfRange,
    message: 'The duration is outside the allowed booking duration',
  },
  dateOutOfRange: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    code: ErrorCode.QuoteDateOutOfRange,
    message: 'The date is in the past or more than a year ahead',
  },
  notAdmin: {
    status: HttpStatus.FORBIDDEN,
    code: ErrorCode.Forbidden,
    message: 'You are no longer an active Admin',
  },
} as const satisfies Record<string, ErrorDefinition>;
