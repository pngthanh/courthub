import { SetMetadata } from '@nestjs/common';
import type { Role } from '../../generated/prisma/enums';

export const ROLES_KEY = 'courthub:roles';

/**
 * Restricts a controller or route to the listed roles (checked by RolesGuard). Without it, any
 * signed-in user may call the route. Example: `@Roles(Role.STAFF, Role.ADMIN)`.
 */
export const Roles = (...roles: [Role, ...Role[]]): MethodDecorator & ClassDecorator =>
  SetMetadata(ROLES_KEY, roles);
