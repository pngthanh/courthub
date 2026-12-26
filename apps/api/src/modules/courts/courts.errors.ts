import { HttpStatus } from '@nestjs/common';
import type { ErrorDefinition } from '../../common/errors/error-definition';
import { ErrorCode } from '../../common/errors/error-code';

export const CourtErrors = {
  courtNotFound: {
    status: HttpStatus.NOT_FOUND,
    code: ErrorCode.NotFound,
    message: 'Court not found',
  },
  codeTaken: {
    status: HttpStatus.CONFLICT,
    code: ErrorCode.CourtCodeTaken,
    message: 'Another court already uses this code',
  },
  changedMeanwhile: {
    status: HttpStatus.CONFLICT,
    code: ErrorCode.Conflict,
    message: 'The court was changed by someone else after you loaded it',
  },
  hasBookings: {
    status: HttpStatus.CONFLICT,
    code: ErrorCode.CourtHasBookings,
    message: 'Bookings still hold this court now or later',
  },
  maintenanceNotFound: {
    status: HttpStatus.NOT_FOUND,
    code: ErrorCode.NotFound,
    message: 'Maintenance not found',
  },
  maintenanceOverlap: {
    status: HttpStatus.CONFLICT,
    code: ErrorCode.MaintenanceOverlap,
    message: 'Another maintenance of this court overlaps the window',
  },
  maintenanceBookingConflict: {
    status: HttpStatus.CONFLICT,
    code: ErrorCode.MaintenanceBookingConflict,
    message: 'Bookings hold the court during the window',
  },
  maintenanceInPast: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    code: ErrorCode.MaintenanceInPast,
    message: 'The window starts before the current half hour',
  },
  maintenanceEnded: {
    status: HttpStatus.CONFLICT,
    code: ErrorCode.MaintenanceEnded,
    message: 'The maintenance already ended and stays in the history',
  },
  notAdmin: {
    status: HttpStatus.FORBIDDEN,
    code: ErrorCode.Forbidden,
    message: 'You are no longer an active Admin',
  },
} as const satisfies Record<string, ErrorDefinition>;
