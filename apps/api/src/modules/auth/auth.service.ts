import { Injectable, Logger } from '@nestjs/common';
import { readDecisionTime } from '../../common/database/decision-time';
import { runInTransaction, type TransactionClient } from '../../common/database/run-in-transaction';
import { AuthErrors } from '../../common/auth/auth-errors';
import type { AppException } from '../../common/errors/app.exception';
import { CommonErrors } from '../../common/errors/common-errors';
import { toException } from '../../common/errors/error-definition';
import { TokenRevokeReason, UserStatus } from '../../generated/prisma/enums';
import { PrismaService } from '../../prisma/prisma.service';
import { toUserProfileDto, type UserAuthState } from '../users/user-profile';
import { takenFieldsConflict, UsersService } from '../users/users.service';
import { AccessTokenService } from './access-token.service';
import { ACCESS_TOKEN_TTL_SECONDS } from './auth.constants';
import { SessionErrors } from './auth.errors';
import type { AuthSessionDto } from './dto/auth-session.dto';
import type { ChangePasswordDto } from './dto/change-password.dto';
import type { LoginDto } from './dto/login.dto';
import type { RegisterDto } from './dto/register.dto';
import { PasswordHasher } from './password-hasher';
import { decideRefresh, hashRefreshToken, isWellFormedRefreshToken } from './refresh-token';
import { type ClientInfo, RefreshTokenRepository } from './refresh-token.repository';

/** A session as the controller needs it: the body for the client and the cookie value. */
export interface IssuedSession {
  body: AuthSessionDto;
  refreshToken: string;
}

/**
 * Outcome of the refresh transaction. A detected reuse is returned instead of thrown, so the
 * transaction commits the family revocation before the 401 is sent: throwing inside it would
 * roll the revocation back and leave a stolen chain usable.
 */
type RefreshOutcome =
  { kind: 'session'; session: IssuedSession } | { kind: 'rejected'; error: AppException };

/**
 * Sign-up, sign-in, token refresh, sign-out and password change (FR-01..FR-06, section 12 of the
 * design).
 *
 * Locking rule for every transaction here: user row first, then refresh token rows (see
 * UsersService.lockForSession), and the decision time read after the locks.
 */
@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly hasher: PasswordHasher,
    private readonly accessTokens: AccessTokenService,
    private readonly refreshTokens: RefreshTokenRepository,
  ) {}

  /**
   * Creates a customer account and signs it in (API-02). The account is always a CUSTOMER and
   * ACTIVE; the DTO has no field that could change that.
   */
  async register(input: RegisterDto, client: ClientInfo): Promise<IssuedSession> {
    // Checked before hashing so a taken email answers quickly and lists every taken field.
    // Two simultaneous registrations can still both pass; the unique index then decides and
    // createCustomer turns the violation into the same 409.
    const conflict = takenFieldsConflict(
      await this.users.findTakenFields(input.email, input.phone),
    );
    if (conflict !== undefined) {
      throw conflict;
    }
    const passwordHash = await this.hasher.hash(input.password);

    return runInTransaction(this.prisma, async (tx) => {
      const now = await readDecisionTime(tx);
      const user = await this.users.createCustomer(
        tx,
        { email: input.email, phone: input.phone, fullName: input.fullName, passwordHash },
        now,
      );
      return (await this.issueSession(tx, user, { client, now })).session;
    });
  }

  /**
   * Signs in with email and password (API-03).
   *
   * - Unknown email and wrong password give the same 401 after the same amount of work, so the
   *   response does not reveal which emails have an account.
   * - A locked account is only reported after the right password: otherwise anyone could probe
   *   which accounts are locked.
   */
  async login(input: LoginDto, client: ClientInfo): Promise<IssuedSession> {
    const account = await this.users.findCredentialsByEmail(input.email);
    if (account === null) {
      await this.hasher.verifyDummy(input.password);
      throw toException(SessionErrors.invalidCredentials);
    }
    if (!(await this.hasher.verify(account.passwordHash, input.password))) {
      throw toException(SessionErrors.invalidCredentials);
    }
    if (account.status === UserStatus.LOCKED) {
      throw toException(AuthErrors.accountLocked);
    }
    if (this.hasher.needsRehash(account.passwordHash)) {
      await this.upgradePasswordHash(account.id, account.passwordHash, input.password);
    }

    return runInTransaction(this.prisma, async (tx) => {
      // Re-read under the lock: a lock or password change that committed after the check above
      // must not get a fresh session.
      const user = await this.users.lockForSession(tx, account.id);
      if (user === null) {
        throw toException(SessionErrors.invalidCredentials);
      }
      if (user.status === UserStatus.LOCKED) {
        throw toException(AuthErrors.accountLocked);
      }
      // A password change increments tokenVersion. Never issue a new session based on
      // credentials verified before that change, even if the account is still active.
      if (user.tokenVersion !== account.tokenVersion) {
        throw toException(SessionErrors.invalidCredentials);
      }
      const now = await readDecisionTime(tx);
      return (await this.issueSession(tx, user, { client, now })).session;
    });
  }

  /**
   * Exchanges a refresh token for a new access token and a new refresh token (API-04), following
   * the rotation protocol of section 12 of the design. Every 401 and 403 means "sign in again";
   * the controller then deletes the cookie.
   */
  async refresh(rawToken: string | undefined, client: ClientInfo): Promise<IssuedSession> {
    if (!isWellFormedRefreshToken(rawToken)) {
      throw toException(SessionErrors.refreshTokenMissing);
    }
    const tokenHash = hashRefreshToken(rawToken);

    const outcome = await runInTransaction(this.prisma, async (tx): Promise<RefreshOutcome> => {
      const ownerId = await this.refreshTokens.findOwnerId(tx, tokenHash);
      if (ownerId === undefined) {
        return { kind: 'rejected', error: toException(SessionErrors.refreshTokenMissing) };
      }
      const user = await this.users.lockForSession(tx, ownerId);
      const token = await this.refreshTokens.lockByHash(tx, tokenHash);
      if (user === null || token === undefined) {
        // The account or the token was deleted while we waited for the lock.
        return { kind: 'rejected', error: toException(SessionErrors.refreshTokenMissing) };
      }
      if (user.status === UserStatus.LOCKED) {
        // Locking already revoked every token; say why instead of reporting a reuse.
        return { kind: 'rejected', error: toException(AuthErrors.accountLocked) };
      }

      const now = await readDecisionTime(tx);
      const familyActive =
        token.revokedAt !== null &&
        (await this.refreshTokens.isFamilyActive(tx, token.familyId, now));

      switch (decideRefresh(token, now, familyActive)) {
        case 'rotate': {
          const { session, refreshTokenId } = await this.issueSession(tx, user, {
            client,
            now,
            familyId: token.familyId,
          });
          await this.refreshTokens.markRotated(tx, token.id, refreshTokenId, now);
          return { kind: 'session', session };
        }
        case 'grace': {
          // A concurrent request rotated this token seconds ago: give this one its own token
          // in the same family instead of signing the user out (C-16 of the design). The old
          // token keeps pointing at its first replacement.
          const { session } = await this.issueSession(tx, user, {
            client,
            now,
            familyId: token.familyId,
          });
          return { kind: 'session', session };
        }
        case 'expired':
          return { kind: 'rejected', error: toException(SessionErrors.refreshTokenExpired) };
        case 'reuse': {
          const revoked = await this.refreshTokens.revokeFamily(
            tx,
            token.familyId,
            TokenRevokeReason.REUSE_DETECTED,
            now,
          );
          // Security event: ids only, never the token or its hash.
          this.logger.warn(
            { userId: user.id, familyId: token.familyId, revokedTokens: revoked },
            'Refresh token reuse detected; session family revoked',
          );
          return { kind: 'rejected', error: toException(SessionErrors.refreshTokenReused) };
        }
      }
    });

    if (outcome.kind === 'rejected') {
      throw outcome.error;
    }
    return outcome.session;
  }

  /**
   * Signs this device out (API-05): revokes the token of the cookie and any token issued from it
   * in the same sign-in, so a grace sibling cannot keep the session alive. Other devices stay
   * signed in. Succeeds even without a valid token: the goal, "this browser has no session", is
   * reached either way.
   */
  async logout(rawToken: string | undefined): Promise<void> {
    if (!isWellFormedRefreshToken(rawToken)) {
      return;
    }
    const tokenHash = hashRefreshToken(rawToken);
    await runInTransaction(this.prisma, async (tx) => {
      const ownerId = await this.refreshTokens.findOwnerId(tx, tokenHash);
      if (ownerId === undefined) {
        return;
      }
      await this.users.lockForSession(tx, ownerId);
      const token = await this.refreshTokens.lockByHash(tx, tokenHash);
      if (token === undefined) {
        return;
      }
      const now = await readDecisionTime(tx);
      await this.refreshTokens.revokeFamily(tx, token.familyId, TokenRevokeReason.LOGOUT, now);
    });
  }

  /**
   * Changes the password of the signed-in user (API-08). Every other device is signed out and
   * every older access token stops working; this device receives a new session.
   *
   * A wrong current password returns 422, not 401: the web app treats 401 as "refresh the
   * session and retry", which would turn a typo into a refresh loop.
   */
  async changePassword(
    userId: string,
    input: ChangePasswordDto,
    client: ClientInfo,
  ): Promise<IssuedSession> {
    const currentHash = await this.users.findPasswordHash(userId);
    if (currentHash === null) {
      throw toException(AuthErrors.accountNotFound);
    }
    if (!(await this.hasher.verify(currentHash, input.currentPassword))) {
      throw toException(SessionErrors.currentPasswordIncorrect);
    }
    if (input.newPassword === input.currentPassword) {
      throw toException(CommonErrors.validationFailed, [
        { field: 'newPassword', messages: ['newPassword must differ from the current password'] },
      ]);
    }
    // Hashing takes ~100 ms; it is done before the transaction so no lock is held meanwhile.
    const newHash = await this.hasher.hash(input.newPassword);

    return runInTransaction(this.prisma, async (tx) => {
      const user = await this.users.changePassword(tx, userId, currentHash, newHash);
      const now = await readDecisionTime(tx);
      await this.refreshTokens.revokeAllForUser(
        tx,
        userId,
        TokenRevokeReason.PASSWORD_CHANGED,
        now,
      );
      return (await this.issueSession(tx, user, { client, now })).session;
    });
  }

  /** Stores a new refresh token for `user` and signs an access token for its current version. */
  private async issueSession(
    tx: TransactionClient,
    user: UserAuthState,
    params: { client: ClientInfo; now: Date; familyId?: string },
  ): Promise<{ session: IssuedSession; refreshTokenId: string }> {
    const refresh = await this.refreshTokens.issue(tx, {
      userId: user.id,
      familyId: params.familyId,
      client: params.client,
      now: params.now,
    });
    const accessToken = await this.accessTokens.sign({ sub: user.id, ver: user.tokenVersion });
    return {
      session: {
        body: {
          accessToken,
          tokenType: 'Bearer',
          expiresIn: ACCESS_TOKEN_TTL_SECONDS,
          user: toUserProfileDto(user),
        },
        refreshToken: refresh.token,
      },
      refreshTokenId: refresh.id,
    };
  }

  /** Best effort: a failed upgrade must not fail the login, the old hash still works. */
  private async upgradePasswordHash(
    userId: string,
    oldHash: string,
    password: string,
  ): Promise<void> {
    try {
      await this.users.replacePasswordHashIfUnchanged(
        userId,
        oldHash,
        await this.hasher.hash(password),
      );
    } catch (error) {
      this.logger.warn({ err: error, userId }, 'Could not upgrade the password hash');
    }
  }
}
