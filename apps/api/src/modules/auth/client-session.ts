import type { Request, Response } from 'express';
import { REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH } from './auth.constants';
import { clearedRefreshCookieOptions, refreshCookieOptions } from './refresh-cookie';
import type { ClientInfo } from './refresh-token.repository';

/**
 * Glue between HTTP and AuthService: what the request tells about the client, and how the
 * refresh token travels back (cookie only, never the response body).
 */

export function clientInfoOf(request: Request): ClientInfo {
  return { userAgent: request.headers['user-agent'], ip: request.ip };
}

export function setRefreshCookie(response: Response, token: string, secure: boolean): void {
  response.cookie(REFRESH_COOKIE_NAME, token, refreshCookieOptions(secure));
}

export function clearRefreshCookie(response: Response, secure: boolean): void {
  response.clearCookie(REFRESH_COOKIE_NAME, clearedRefreshCookieOptions(secure));
}

/** Swagger description of the cookie set by register, login, refresh and password change. */
export const SET_REFRESH_COOKIE_HEADER = {
  'Set-Cookie': {
    description:
      `${REFRESH_COOKIE_NAME}=<refresh token>; Path=${REFRESH_COOKIE_PATH}; Max-Age=604800; ` +
      'HttpOnly; SameSite=Strict (plus Secure in production)',
    schema: { type: 'string' },
  },
} as const;
