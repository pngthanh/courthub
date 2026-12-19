import { HttpStatus } from '@nestjs/common';
import type { ErrorDefinition } from '../../common/errors/error-definition';
import { ErrorCode } from '../../common/errors/error-code';

/** Errors of the user management (API-42 to API-45) and the customer lookup (API-23). */
export const AdminUserErrors = {
  userNotFound: {
    status: HttpStatus.NOT_FOUND,
    code: ErrorCode.NotFound,
    message: 'User not found',
  },
  lastAdmin: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    code: ErrorCode.LastAdmin,
    message: 'The change would leave no active Admin',
  },
  selfAction: {
    status: HttpStatus.UNPROCESSABLE_ENTITY,
    code: ErrorCode.SelfActionNotAllowed,
    message: 'Admins cannot lock their own account or change their own role',
  },
  actorNoLongerAdmin: {
    status: HttpStatus.FORBIDDEN,
    code: ErrorCode.Forbidden,
    message: 'You are no longer an active Admin',
  },
} as const satisfies Record<string, ErrorDefinition>;
