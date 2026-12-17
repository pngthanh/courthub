import { API_PREFIX } from '../../common/http/api-prefix';

/**
 * Session parameters from the project design (NFR-04). They are constants, not environment
 * variables: changing them changes the security model and must go through a code review.
 */

/** Access tokens are short-lived: a stolen one is useless after 15 minutes. */
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;

/** A refresh token lives 7 days; every refresh issues a new one, so an active session slides. */
export const REFRESH_TOKEN_TTL_SECONDS = 7 * 24 * 60 * 60;

/**
 * A token rotated less than this long ago may be presented again without being treated as
 * stolen: two tabs or two requests often refresh at the same moment (section 12 of the design).
 */
export const REFRESH_REUSE_GRACE_SECONDS = 20;

/** 32 random bytes = 256 bits, written as 43 base64url characters. */
export const REFRESH_TOKEN_BYTES = 32;
export const REFRESH_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const REFRESH_COOKIE_NAME = 'courthub_refresh';
/** The browser sends the refresh cookie to /api/v1/auth/* only, never to other API calls. */
export const REFRESH_COOKIE_PATH = `/${API_PREFIX}/auth`;

export const JWT_ISSUER = 'courthub-api';
export const JWT_AUDIENCE = 'courthub-web';

/** Longest User-Agent stored with a session; longer values are cut. */
export const USER_AGENT_MAX_LENGTH = 512;

/** Rate limits per client IP (NFR-07). ttl is in milliseconds. */
export const RateLimits = {
  /** Fallback for /auth/* routes without their own limit (refresh, logout). */
  default: { limit: 60, ttl: 60_000 },
  login: { limit: 5, ttl: 60_000 },
  register: { limit: 3, ttl: 60_000 },
  /** Guessing the current password with a stolen access token is limited too. */
  changePassword: { limit: 5, ttl: 60_000 },
} as const;
