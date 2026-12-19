import { HttpStatus } from '@nestjs/common';
import type { ErrorDefinition } from '../../common/errors/error-definition';
import { ErrorCode } from '../../common/errors/error-code';

export const SettingsErrors = {
  notInitialised: {
    status: HttpStatus.NOT_FOUND,
    code: ErrorCode.NotFound,
    message: 'Facility settings do not exist yet; run the database seed',
  },
  changedMeanwhile: {
    status: HttpStatus.CONFLICT,
    code: ErrorCode.Conflict,
    message: 'The settings were changed by someone else after you loaded them',
  },
  openingHoursConflict: {
    status: HttpStatus.CONFLICT,
    code: ErrorCode.OpeningHoursConflict,
    message: 'Future bookings would fall outside the new opening hours',
  },
  priceTableIncomplete: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    code: ErrorCode.PriceTableIncomplete,
    message: 'The price table does not cover the new opening hours',
  },
  notAdmin: {
    status: HttpStatus.FORBIDDEN,
    code: ErrorCode.Forbidden,
    message: 'You are no longer an active Admin',
  },
} as const satisfies Record<string, ErrorDefinition>;
