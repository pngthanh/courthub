import { HttpStatus } from '@nestjs/common';
import type { ErrorDefinition } from '../../common/errors/error-definition';
import { ErrorCode } from '../../common/errors/error-code';

export const UserErrors = {
  emailTaken: {
    status: HttpStatus.CONFLICT,
    code: ErrorCode.EmailTaken,
    message: 'Email is already registered',
  },
  phoneTaken: {
    status: HttpStatus.CONFLICT,
    code: ErrorCode.PhoneTaken,
    message: 'Phone number is already registered',
  },
  concurrentPasswordChange: {
    status: HttpStatus.CONFLICT,
    code: ErrorCode.Conflict,
    message: 'The password was changed by another request',
  },
} as const satisfies Record<string, ErrorDefinition>;
