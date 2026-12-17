import { TokenRevokeReason } from '../../generated/prisma/enums';
import {
  decideRefresh,
  generateRefreshToken,
  hashRefreshToken,
  isWellFormedRefreshToken,
  type RefreshTokenState,
} from './refresh-token';

const NOW = new Date('2027-01-05T10:00:00.000Z');
const secondsBefore = (seconds: number) => new Date(NOW.getTime() - seconds * 1000);
const secondsAfter = (seconds: number) => new Date(NOW.getTime() + seconds * 1000);

function token(overrides: Partial<RefreshTokenState> = {}): RefreshTokenState {
  return { expiresAt: secondsAfter(3600), revokedAt: null, revokedReason: null, ...overrides };
}

describe('refresh token values', () => {
  it('generates 256-bit base64url tokens that are all different', () => {
    const tokens = Array.from({ length: 50 }, generateRefreshToken);
    expect(new Set(tokens).size).toBe(50);
    for (const value of tokens) {
      expect(value).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(Buffer.from(value, 'base64url')).toHaveLength(32);
    }
  });

  it('stores SHA-256 as 64 lower-case hex characters', () => {
    expect(hashRefreshToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it.each([
    [generateRefreshToken(), true],
    ['short', false],
    ['A'.repeat(44), false],
    [`${'A'.repeat(42)}=`, false],
    [`${'A'.repeat(42)}+`, false],
    [undefined, false],
    [42, false],
  ])('recognises well-formed tokens (%j → %s)', (value, expected) => {
    expect(isWellFormedRefreshToken(value)).toBe(expected);
  });
});

describe('decideRefresh (section 12 of the design)', () => {
  const rotated = (secondsAgo: number) =>
    token({ revokedAt: secondsBefore(secondsAgo), revokedReason: TokenRevokeReason.ROTATED });

  it('rotates a valid token', () => {
    expect(decideRefresh(token(), NOW, false)).toBe('rotate');
  });

  it('refuses an expired token that was never revoked, without treating it as theft', () => {
    expect(decideRefresh(token({ expiresAt: NOW }), NOW, true)).toBe('expired');
  });

  it.each([0, 1, 19.999, 20])('allows a sibling for a token rotated %s s ago', (secondsAgo) => {
    expect(decideRefresh(rotated(secondsAgo), NOW, true)).toBe('grace');
  });

  it.each([20.001, 21, 3600])('treats a token rotated %s s ago as reused', (secondsAgo) => {
    expect(decideRefresh(rotated(secondsAgo), NOW, true)).toBe('reuse');
  });

  it('gives no grace once the session is over (logout, password change, lock)', () => {
    expect(decideRefresh(rotated(1), NOW, false)).toBe('reuse');
  });

  it.each([
    TokenRevokeReason.LOGOUT,
    TokenRevokeReason.REUSE_DETECTED,
    TokenRevokeReason.ACCOUNT_LOCKED,
    TokenRevokeReason.PASSWORD_CHANGED,
  ])('treats a token revoked for %s as reused, even a second later', (reason) => {
    expect(
      decideRefresh(token({ revokedAt: secondsBefore(1), revokedReason: reason }), NOW, true),
    ).toBe('reuse');
  });

  it('gives no grace to a rotated token that has expired meanwhile', () => {
    expect(decideRefresh({ ...rotated(1), expiresAt: secondsBefore(0.5) }, NOW, true)).toBe(
      'reuse',
    );
  });
});
