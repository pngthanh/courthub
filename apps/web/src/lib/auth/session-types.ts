import {
  isIsoUtcTimestamp,
  isNonNegativeNumber,
  isRecord,
  ResponseFormatError,
} from '@/lib/api/response-format';
import { isRole, type Role } from './roles';

/** The signed-in user as the API returns it (UserProfileDto). */
export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  role: Role;
  createdAt: string;
}

/** Body of login, register, refresh and password change (AuthSessionDto). */
export interface AuthSession {
  accessToken: string;
  expiresIn: number;
  user: SessionUser;
}

function requireString(value: Record<string, unknown>, key: string): string {
  const field = value[key];
  if (typeof field !== 'string' || field === '') {
    throw new ResponseFormatError(`${key} must be a non-empty string`);
  }
  return field;
}

export function parseSessionUser(value: unknown): SessionUser {
  if (!isRecord(value)) {
    throw new ResponseFormatError('user must be an object');
  }
  if (!isRole(value.role)) {
    throw new ResponseFormatError('user.role is not a known role');
  }
  if (!isIsoUtcTimestamp(value.createdAt)) {
    throw new ResponseFormatError('user.createdAt must be an ISO timestamp');
  }
  // Only the known fields are copied: nothing unexpected ends up in the app state.
  return {
    id: requireString(value, 'id'),
    email: requireString(value, 'email'),
    fullName: requireString(value, 'fullName'),
    phone: requireString(value, 'phone'),
    role: value.role,
    createdAt: value.createdAt,
  };
}

export function parseAuthSession(value: unknown): AuthSession {
  if (!isRecord(value)) {
    throw new ResponseFormatError('session must be an object');
  }
  if (value.tokenType !== 'Bearer') {
    throw new ResponseFormatError('tokenType must be Bearer');
  }
  if (!isNonNegativeNumber(value.expiresIn)) {
    throw new ResponseFormatError('expiresIn must be a number');
  }
  return {
    accessToken: requireString(value, 'accessToken'),
    expiresIn: value.expiresIn,
    user: parseSessionUser(value.user),
  };
}
