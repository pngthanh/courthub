import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { TransactionClient } from '../../common/database/run-in-transaction';
import { TokenRevokeReason } from '../../generated/prisma/enums';
import { REFRESH_TOKEN_TTL_SECONDS, USER_AGENT_MAX_LENGTH } from './auth.constants';
import { generateRefreshToken, hashRefreshToken, type RefreshTokenState } from './refresh-token';

/** Where a session was opened, stored with each refresh token to help investigate abuse. */
export interface ClientInfo {
  userAgent?: string;
  ip?: string;
}

export interface LockedRefreshToken extends RefreshTokenState {
  id: string;
  userId: string;
  familyId: string;
}

export interface IssuedRefreshToken {
  id: string;
  /** The raw token for the cookie. It exists only in this object and in the response. */
  token: string;
  expiresAt: Date;
}

interface RefreshTokenRow {
  id: string;
  user_id: string;
  family_id: string;
  expires_at: Date;
  revoked_at: Date | null;
  revoked_reason: TokenRevokeReason | null;
}

/**
 * Database operations on `refresh_tokens`. Every method takes the transaction client: tokens are
 * only ever changed inside AuthService's transactions, after the locks described there.
 */
@Injectable()
export class RefreshTokenRepository {
  /** Inserts a new token, in `familyId` or in a new family, and returns the raw value once. */
  async issue(
    tx: TransactionClient,
    params: { userId: string; familyId?: string; client: ClientInfo; now: Date },
  ): Promise<IssuedRefreshToken> {
    const token = generateRefreshToken();
    const expiresAt = new Date(params.now.getTime() + REFRESH_TOKEN_TTL_SECONDS * 1000);
    const row = await tx.refreshToken.create({
      data: {
        userId: params.userId,
        tokenHash: hashRefreshToken(token),
        // A new sign-in starts a new family; rotation keeps the family of the old token.
        familyId: params.familyId ?? randomUUID(),
        expiresAt,
        userAgent: params.client.userAgent?.slice(0, USER_AGENT_MAX_LENGTH) ?? null,
        ip: params.client.ip ?? null,
        createdAt: params.now,
      },
      select: { id: true },
    });
    return { id: row.id, token, expiresAt };
  }

  /** Owner of a token, read without a lock, so the caller can lock the user row first. */
  async findOwnerId(tx: TransactionClient, tokenHash: string): Promise<string | undefined> {
    const row = await tx.refreshToken.findUnique({
      where: { tokenHash },
      select: { userId: true },
    });
    return row?.userId;
  }

  /**
   * Locks the token row (FOR UPDATE): two requests with the same token queue up here, and the
   * second one sees what the first one did (section 12 of the design).
   */
  async lockByHash(
    tx: TransactionClient,
    tokenHash: string,
  ): Promise<LockedRefreshToken | undefined> {
    const rows = await tx.$queryRaw<RefreshTokenRow[]>`
      SELECT id, user_id, family_id, expires_at, revoked_at, revoked_reason
      FROM refresh_tokens
      WHERE token_hash = ${tokenHash}
      FOR UPDATE`;
    const row = rows[0];
    return row === undefined
      ? undefined
      : {
          id: row.id,
          userId: row.user_id,
          familyId: row.family_id,
          expiresAt: row.expires_at,
          revokedAt: row.revoked_at,
          revokedReason: row.revoked_reason,
        };
  }

  /** Whether the family still has a token that can be used: the session is still alive. */
  async isFamilyActive(tx: TransactionClient, familyId: string, now: Date): Promise<boolean> {
    const count = await tx.refreshToken.count({
      where: { familyId, revokedAt: null, expiresAt: { gt: now } },
    });
    return count > 0;
  }

  async markRotated(
    tx: TransactionClient,
    id: string,
    replacedById: string,
    now: Date,
  ): Promise<void> {
    await tx.refreshToken.update({
      where: { id },
      data: { revokedAt: now, revokedReason: TokenRevokeReason.ROTATED, replacedById },
    });
  }

  /**
   * Revokes every token of the family that is not revoked yet. Tokens revoked earlier keep their
   * original reason and time, so the history of the chain stays readable.
   */
  async revokeFamily(
    tx: TransactionClient,
    familyId: string,
    reason: TokenRevokeReason,
    now: Date,
  ): Promise<number> {
    const { count } = await tx.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: now, revokedReason: reason },
    });
    return count;
  }

  /** Revokes every not yet revoked token of the user: all devices are signed out. */
  async revokeAllForUser(
    tx: TransactionClient,
    userId: string,
    reason: TokenRevokeReason,
    now: Date,
  ): Promise<number> {
    const { count } = await tx.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: now, revokedReason: reason },
    });
    return count;
  }
}
