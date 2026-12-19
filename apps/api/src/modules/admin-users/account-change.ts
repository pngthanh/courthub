import { Role, UserStatus } from '../../generated/prisma/enums';
import type { AdministeredUser } from '../users/users.service';

/**
 * Pure rules for changing an account's role or status (BR-31, section 12 of the design). The
 * service reads the inputs under row locks and applies the decision; keeping the rules here
 * lets every branch be tested without a database.
 */

export type AccountChange = { role: Role } | { status: UserStatus };

export type AccountChangeDecision =
  /** Write the change. */
  | 'apply'
  /** The account already has this value: nothing to write, token_version stays the same. */
  | 'unchanged'
  /** The change would remove the last active Admin. */
  | 'last-admin'
  /** The person asking is no longer an active Admin (demoted or locked meanwhile). */
  | 'actor-not-admin';

function isActiveAdmin(user: { role: Role; status: UserStatus }): boolean {
  return user.role === Role.ADMIN && user.status === UserStatus.ACTIVE;
}

function after(user: AdministeredUser, change: AccountChange): AdministeredUser {
  return 'role' in change ? { ...user, role: change.role } : { ...user, status: change.status };
}

/**
 * @param activeAdminIds ids of the active Admins locked by this transaction
 * @param actorId the Admin asking; never equal to `target.id` (self changes are refused earlier)
 */
export function decideAccountChange(input: {
  actorId: string;
  target: AdministeredUser;
  change: AccountChange;
  activeAdminIds: readonly string[];
}): AccountChangeDecision {
  const { actorId, target, change, activeAdminIds } = input;
  const next = after(target, change);

  // Checked first, as the design describes: of two Admins demoting each other at the same time,
  // the second one finds a single Admin left and gets LAST_ADMIN.
  if (isActiveAdmin(target) && !isActiveAdmin(next)) {
    const othersLeft = activeAdminIds.filter((id) => id !== target.id).length;
    if (othersLeft < 1) {
      return 'last-admin';
    }
  }
  if (!activeAdminIds.includes(actorId)) {
    return 'actor-not-admin';
  }
  return next.role === target.role && next.status === target.status ? 'unchanged' : 'apply';
}
