import type { Role } from '../../generated/prisma/enums';

/**
 * The signed-in user of the current request, read from the database by JwtAuthGuard on every
 * request (never taken from the token), so a lock or a role change applies at once.
 */
export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  role: Role;
  createdAt: Date;
}
