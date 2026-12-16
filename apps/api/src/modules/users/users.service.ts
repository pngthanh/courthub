import { Injectable } from '@nestjs/common';
import { getViolatedConstraint } from '../../common/database/postgres-error';
import type { TransactionClient } from '../../common/database/run-in-transaction';
import type { AppException } from '../../common/errors/app.exception';
import { toException } from '../../common/errors/error-definition';
import { Role } from '../../generated/prisma/enums';
import { PrismaService } from '../../prisma/prisma.service';
import { USER_AUTH_STATE_SELECT, type UserAuthState } from './user-profile';
import { UserErrors } from './users.errors';

/** Either the shared client or the client of a running transaction. */
type Db = TransactionClient;

export interface NewCustomer {
  email: string;
  phone: string;
  fullName: string;
  passwordHash: string;
}

export interface ProfileChanges {
  fullName?: string;
  phone?: string;
}

export interface UserCredentials extends UserAuthState {
  passwordHash: string;
}

/** Which unique account fields are already used by another account. */
export interface TakenFields {
  email: boolean;
  phone: boolean;
}

/**
 * 409 for a registration or profile change that collides with another account. The code names
 * the first field (email before phone) and `details.fields` lists every taken field, so the web
 * app can mark all of them at once.
 */
export function takenFieldsConflict(taken: TakenFields): AppException | undefined {
  const fields = (['email', 'phone'] as const).filter((field) => taken[field]);
  if (fields.length === 0) {
    return undefined;
  }
  return toException(fields[0] === 'email' ? UserErrors.emailTaken : UserErrors.phoneTaken, {
    fields,
  });
}

/**
 * Two requests can pass the "already taken?" check at the same time; the unique index then
 * rejects the second write. This turns that database error into the same 409 as the check.
 */
function uniqueViolationConflict(error: unknown): AppException | undefined {
  switch (getViolatedConstraint(error)) {
    case 'users_email_key':
      return takenFieldsConflict({ email: true, phone: false });
    case 'users_phone_key':
      return takenFieldsConflict({ email: false, phone: true });
    default:
      return undefined;
  }
}

/**
 * Owner of the `users` table. Other modules read and change accounts only through this service,
 * and the password hash never leaves it except for the credential check of AuthService.
 */
@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  /** Profile, status and token version: what JwtAuthGuard needs on every request. */
  findAuthState(id: string, db: Db = this.prisma): Promise<UserAuthState | null> {
    return db.user.findUnique({ where: { id }, select: USER_AUTH_STATE_SELECT });
  }

  /** For login: the account with its password hash, looked up by normalized email. */
  findCredentialsByEmail(email: string): Promise<UserCredentials | null> {
    return this.prisma.user.findUnique({
      where: { email },
      select: { ...USER_AUTH_STATE_SELECT, passwordHash: true },
    });
  }

  /** For changing the password: the current hash of a signed-in user. */
  async findPasswordHash(id: string): Promise<string | null> {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { passwordHash: true },
    });
    return user?.passwordHash ?? null;
  }

  async findTakenFields(
    email: string | undefined,
    phone: string | undefined,
    excludeUserId?: string,
  ): Promise<TakenFields> {
    const conditions = [
      ...(email !== undefined ? [{ email }] : []),
      ...(phone !== undefined ? [{ phone }] : []),
    ];
    if (conditions.length === 0) {
      return { email: false, phone: false };
    }
    const others = await this.prisma.user.findMany({
      where: {
        OR: conditions,
        ...(excludeUserId !== undefined && { id: { not: excludeUserId } }),
      },
      select: { email: true, phone: true },
      take: 2,
    });
    return {
      email: email !== undefined && others.some((user) => user.email === email),
      phone: phone !== undefined && others.some((user) => user.phone === phone),
    };
  }

  /**
   * Creates a customer account. The role is always CUSTOMER here: registration has no way to ask
   * for another role (FR-01); staff accounts are created by an admin in the users module (M4).
   */
  async createCustomer(tx: Db, data: NewCustomer, now: Date): Promise<UserAuthState> {
    try {
      return await tx.user.create({
        data: { ...data, role: Role.CUSTOMER, createdAt: now, updatedAt: now },
        select: USER_AUTH_STATE_SELECT,
      });
    } catch (error) {
      throw uniqueViolationConflict(error) ?? error;
    }
  }

  /**
   * Changes name and/or phone (API-07). Only these two columns can be written here, whatever the
   * caller passes; an empty change writes nothing and returns the current profile.
   */
  async updateProfile(id: string, changes: ProfileChanges): Promise<UserAuthState | null> {
    const { fullName, phone } = changes;
    if (fullName === undefined && phone === undefined) {
      return this.findAuthState(id);
    }
    const conflict = takenFieldsConflict(await this.findTakenFields(undefined, phone, id));
    if (conflict !== undefined) {
      throw conflict;
    }
    try {
      return await this.prisma.user.update({
        where: { id },
        data: { fullName, phone },
        select: USER_AUTH_STATE_SELECT,
      });
    } catch (error) {
      throw uniqueViolationConflict(error) ?? error;
    }
  }

  /**
   * Upgrades a hash created with older Argon2 parameters after a successful login. Only replaces
   * the exact hash that was verified, so it can never undo a password change made meanwhile.
   */
  async replacePasswordHashIfUnchanged(
    id: string,
    verifiedHash: string,
    newHash: string,
  ): Promise<void> {
    await this.prisma.user.updateMany({
      where: { id, passwordHash: verifiedHash },
      data: { passwordHash: newHash },
    });
  }

  /**
   * Locks the user row FOR SHARE and returns its current state, for transactions that issue or
   * revoke refresh tokens of this user.
   *
   * Lock order (section 10 of the design: configuration → user → ...; refresh tokens come after
   * their user): sessions take the user row first, then token rows. Login, refresh and logout use
   * a SHARE lock, so they never block each other; a password change (and, from M4, a lock or a
   * role change) takes the row exclusively and waits for them, or they wait for it, and then see
   * its result. Taking the locks in one order everywhere means two of these transactions cannot
   * deadlock.
   */
  async lockForSession(tx: Db, id: string): Promise<UserAuthState | null> {
    await tx.$queryRaw`SELECT 1 FROM users WHERE id = ${id}::uuid FOR SHARE`;
    return tx.user.findUnique({ where: { id }, select: USER_AUTH_STATE_SELECT });
  }

  /**
   * Sets a new password inside the caller's transaction and increases token_version, which
   * invalidates every access token issued before (section 12 of the design).
   *
   * The row is locked first, with FOR NO KEY UPDATE: exclusive against other changes and against
   * the SHARE lock of sessions, but not against foreign-key checks (inserting a refresh token for
   * this user only needs KEY SHARE). `verifiedHash` is the hash the caller checked the current
   * password against. If another request changed the password in between, the change is refused
   * with 409 instead of silently overwriting it.
   */
  async changePassword(
    tx: Db,
    id: string,
    verifiedHash: string,
    newHash: string,
  ): Promise<UserAuthState> {
    const locked = await tx.$queryRaw<{ password_hash: string }[]>`
      SELECT password_hash FROM users WHERE id = ${id}::uuid FOR NO KEY UPDATE`;
    if (locked[0]?.password_hash !== verifiedHash) {
      throw toException(UserErrors.concurrentPasswordChange);
    }
    return tx.user.update({
      where: { id },
      data: { passwordHash: newHash, tokenVersion: { increment: 1 } },
      select: USER_AUTH_STATE_SELECT,
    });
  }
}
