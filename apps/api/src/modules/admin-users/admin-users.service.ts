import { Injectable, Logger } from '@nestjs/common';
import { readDecisionTime } from '../../common/database/decision-time';
import { runInTransaction, type TransactionClient } from '../../common/database/run-in-transaction';
import type { AppException } from '../../common/errors/app.exception';
import { toException } from '../../common/errors/error-definition';
import { offsetOf, pageInfo } from '../../common/pagination/pagination';
import { type Role, TokenRevokeReason, UserStatus } from '../../generated/prisma/enums';
import { PrismaService } from '../../prisma/prisma.service';
import { PasswordHasher } from '../auth/password-hasher';
import { RefreshTokenRepository } from '../auth/refresh-token.repository';
import type { AdminUserRecord } from '../users/user-profile';
import { takenFieldsConflict, UsersService } from '../users/users.service';
import { type AccountChange, decideAccountChange } from './account-change';
import { AdminUserErrors } from './admin-users.errors';
import type { CreateStaffDto } from './dto/create-staff.dto';
import { type AdminUserDto, type AdminUserPageDto, toAdminUserDto } from './dto/admin-user.dto';
import type { ListUsersQueryDto } from './dto/list-users-query.dto';

type ChangeOutcome =
  { kind: 'done'; user: AdminUserRecord } | { kind: 'rejected'; error: AppException };

/**
 * User management for Admins (FR-24, UC-22): list, details, staff accounts, roles and locks.
 *
 * Every write starts with the same lock sequence (section 12 of the design), which also keeps
 * the M3 order "user rows before token rows":
 *   1. all ACTIVE ADMIN rows, FOR UPDATE, in id order;
 *   2. the target account, FOR NO KEY UPDATE;
 *   3. its refresh tokens (only when locking it).
 * Two Admin changes therefore never run side by side, and the actor's own rights are re-checked
 * under the lock: an Admin demoted a moment ago cannot finish a change they started before.
 */
@Injectable()
export class AdminUsersService {
  private readonly logger = new Logger(AdminUsersService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly hasher: PasswordHasher,
    private readonly refreshTokens: RefreshTokenRepository,
  ) {}

  async list(query: ListUsersQueryDto): Promise<AdminUserPageDto> {
    const { rows, total } = await this.users.listUsers({
      role: query.role,
      status: query.status,
      search: query.q,
      offset: offsetOf(query),
      limit: query.pageSize,
    });
    return {
      items: rows.map(toAdminUserDto),
      pagination: pageInfo(query.page, query.pageSize, total),
    };
  }

  async get(id: string): Promise<AdminUserDto> {
    const user = await this.users.findAdminRecord(id);
    if (user === null) {
      throw toException(AdminUserErrors.userNotFound);
    }
    return toAdminUserDto(user);
  }

  /** API-43. The password is hashed before the transaction, so no lock waits on Argon2. */
  async createStaff(actorId: string, input: CreateStaffDto): Promise<AdminUserDto> {
    const conflict = takenFieldsConflict(
      await this.users.findTakenFields(input.email, input.phone),
    );
    if (conflict !== undefined) {
      throw conflict;
    }
    const passwordHash = await this.hasher.hash(input.password);

    const created = await runInTransaction(this.prisma, async (tx) => {
      const admins = await this.users.lockActiveAdmins(tx);
      if (!admins.includes(actorId)) {
        throw toException(AdminUserErrors.actorNoLongerAdmin);
      }
      const now = await readDecisionTime(tx);
      return this.users.createStaff(
        tx,
        { email: input.email, phone: input.phone, fullName: input.fullName, passwordHash },
        now,
      );
    });
    this.logger.log({ actorId, userId: created.id }, 'Staff account created');
    return toAdminUserDto(created);
  }

  /**
   * API-44. A real change increases token_version once, so access tokens with the old role are
   * refused (401 TOKEN_REVOKED); refresh tokens stay valid and the next refresh carries the new
   * role. Asking for the current role changes nothing.
   */
  changeRole(actorId: string, targetId: string, role: Role): Promise<AdminUserDto> {
    return this.change(actorId, targetId, { role });
  }

  /**
   * API-45. Locking increases token_version once and revokes every refresh token in the same
   * transaction; unlocking brings no old session back. Asking for the current status changes
   * nothing.
   */
  changeStatus(actorId: string, targetId: string, status: UserStatus): Promise<AdminUserDto> {
    return this.change(actorId, targetId, { status });
  }

  private async change(
    actorId: string,
    targetId: string,
    change: AccountChange,
  ): Promise<AdminUserDto> {
    if (actorId === targetId) {
      // BR-31: an Admin can neither lock nor demote themselves. Refused before any lock.
      throw toException(AdminUserErrors.selfAction);
    }

    const outcome = await runInTransaction(this.prisma, async (tx): Promise<ChangeOutcome> => {
      const activeAdminIds = await this.users.lockActiveAdmins(tx);
      const target = await this.users.lockForAdministration(tx, targetId);
      if (target === null) {
        return { kind: 'rejected', error: toException(AdminUserErrors.userNotFound) };
      }

      switch (decideAccountChange({ actorId, target, change, activeAdminIds })) {
        case 'last-admin':
          return { kind: 'rejected', error: toException(AdminUserErrors.lastAdmin) };
        case 'actor-not-admin':
          return { kind: 'rejected', error: toException(AdminUserErrors.actorNoLongerAdmin) };
        case 'unchanged':
          return { kind: 'done', user: await this.requireRecord(tx, targetId) };
        case 'apply':
          return { kind: 'done', user: await this.apply(tx, targetId, change) };
      }
    });

    if (outcome.kind === 'rejected') {
      throw outcome.error;
    }
    this.logger.log(
      { actorId, userId: targetId, role: outcome.user.role, status: outcome.user.status },
      'Account changed by an Admin',
    );
    return toAdminUserDto(outcome.user);
  }

  private async apply(
    tx: TransactionClient,
    targetId: string,
    change: AccountChange,
  ): Promise<AdminUserRecord> {
    const now = await readDecisionTime(tx);
    if ('role' in change) {
      return this.users.setRole(tx, targetId, change.role, now);
    }
    const user = await this.users.setStatus(tx, targetId, change.status, now);
    if (change.status === UserStatus.LOCKED) {
      await this.refreshTokens.revokeAllForUser(
        tx,
        targetId,
        TokenRevokeReason.ACCOUNT_LOCKED,
        now,
      );
    }
    return user;
  }

  private async requireRecord(tx: TransactionClient, id: string): Promise<AdminUserRecord> {
    const user = await this.users.findAdminRecord(id, tx);
    if (user === null) {
      throw toException(AdminUserErrors.userNotFound);
    }
    return user;
  }
}
