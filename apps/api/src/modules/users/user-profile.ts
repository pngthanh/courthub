import type { AuthenticatedUser } from '../../common/auth/authenticated-user';
import type { Role, UserStatus } from '../../generated/prisma/enums';
import type { UserProfileDto } from './dto/user-profile.dto';

/** Columns of a user that may leave the users module: everything except the password hash. */
export const USER_PROFILE_SELECT = {
  id: true,
  email: true,
  fullName: true,
  phone: true,
  role: true,
  createdAt: true,
} as const;

/** Profile plus what JwtAuthGuard checks on every request. */
export const USER_AUTH_STATE_SELECT = {
  ...USER_PROFILE_SELECT,
  status: true,
  tokenVersion: true,
} as const;

/** What the admin user management shows: profile, status and last change. Never the hash or the
 * token version. */
export const ADMIN_USER_SELECT = {
  ...USER_PROFILE_SELECT,
  status: true,
  updatedAt: true,
} as const;

export interface AdminUserRecord {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  role: Role;
  status: UserStatus;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserAuthState extends AuthenticatedUser {
  status: UserStatus;
  tokenVersion: number;
}

/** Copies only the public fields, so a hash or a version number can never leak by accident. */
export function toUserProfileDto(user: {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  role: Role;
  createdAt: Date;
}): UserProfileDto {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    role: user.role,
    createdAt: user.createdAt.toISOString(),
  };
}

export function toAuthenticatedUser(user: UserAuthState): AuthenticatedUser {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    role: user.role,
    createdAt: user.createdAt,
  };
}
