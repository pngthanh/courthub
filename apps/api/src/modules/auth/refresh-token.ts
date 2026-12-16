import { createHash, randomBytes } from 'node:crypto';
import { TokenRevokeReason } from '../../generated/prisma/enums';
import {
  REFRESH_REUSE_GRACE_SECONDS,
  REFRESH_TOKEN_BYTES,
  REFRESH_TOKEN_PATTERN,
} from './auth.constants';

/**
 * Pure rules for refresh tokens. No database and no clock: the caller passes the time, so every
 * branch is unit tested with fixed instants.
 */

/** A new opaque refresh token: 256 random bits as base64url. Only its hash is ever stored. */
export function generateRefreshToken(): string {
  return randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
}

/**
 * SHA-256, as 64 lower-case hex characters (the token_hash column). A fast hash is right here,
 * unlike for passwords: the token is 256 random bits, so there is nothing to guess.
 */
export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Cheap check before touching the database: our tokens always have exactly this shape. */
export function isWellFormedRefreshToken(value: unknown): value is string {
  return typeof value === 'string' && REFRESH_TOKEN_PATTERN.test(value);
}

export interface RefreshTokenState {
  expiresAt: Date;
  revokedAt: Date | null;
  revokedReason: TokenRevokeReason | null;
}

/**
 * - `rotate`: valid token: revoke it (ROTATED) and issue its replacement.
 * - `grace`: rotated moments ago by a concurrent request: issue one more token in the same family.
 * - `reuse`: rotated long ago or revoked for another reason: assume it was stolen, revoke the family.
 * - `expired`: past its expiry, never revoked: refuse without touching the family.
 */
export type RefreshDecision = 'rotate' | 'grace' | 'reuse' | 'expired';

/**
 * Decides what a refresh request with this token may do (section 12 of the design).
 *
 * @param familyActive whether the token's family still has a valid token. Grace only applies to a
 *   live session: after a logout, a password change or a lock, an old token gets no new session.
 */
export function decideRefresh(
  token: RefreshTokenState,
  now: Date,
  familyActive: boolean,
): RefreshDecision {
  if (token.revokedAt === null) {
    return token.expiresAt > now ? 'rotate' : 'expired';
  }
  const rotatedRecently =
    token.revokedReason === TokenRevokeReason.ROTATED &&
    now.getTime() - token.revokedAt.getTime() <= REFRESH_REUSE_GRACE_SECONDS * 1000;
  return rotatedRecently && familyActive && token.expiresAt > now ? 'grace' : 'reuse';
}
