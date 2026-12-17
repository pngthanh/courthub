import type { CookieOptions } from 'express';
import { REFRESH_COOKIE_PATH, REFRESH_TOKEN_TTL_SECONDS } from './auth.constants';

/**
 * Attributes of the refresh-token cookie (NFR-04, section 12 of the design):
 * - HttpOnly: page scripts cannot read it, so an XSS bug cannot steal the session.
 * - SameSite=Strict: the browser never attaches it to a request started by another site.
 * - Path=/api/v1/auth: only the auth endpoints receive it.
 * - Secure in production: sent over HTTPS only.
 */
export function refreshCookieOptions(secure: boolean): CookieOptions {
  return { ...clearedRefreshCookieOptions(secure), maxAge: REFRESH_TOKEN_TTL_SECONDS * 1000 };
}

/** Same name, path and flags without a lifetime: what `res.clearCookie` needs to delete it. */
export function clearedRefreshCookieOptions(secure: boolean): CookieOptions {
  return { httpOnly: true, secure, sameSite: 'strict', path: REFRESH_COOKIE_PATH };
}

/**
 * Reads one cookie from a Cookie header ("a=1; b=2"). The API has a single cookie, so a full
 * cookie parser library is not needed. Values that are not valid percent-encoding are ignored.
 */
export function readCookie(header: string | undefined, name: string): string | undefined {
  if (header === undefined) {
    return undefined;
  }
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator === -1 || part.slice(0, separator).trim() !== name) {
      continue;
    }
    const raw = part.slice(separator + 1).trim();
    try {
      return decodeURIComponent(raw.startsWith('"') && raw.endsWith('"') ? raw.slice(1, -1) : raw);
    } catch {
      return undefined;
    }
  }
  return undefined;
}
