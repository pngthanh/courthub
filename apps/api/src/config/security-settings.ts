/**
 * Parsers for the security-related environment variables. They are plain functions so the rules
 * can be unit tested; env.validation.ts turns them into class-validator constraints.
 *
 * Messages describe the problem without echoing the value: JWT_ACCESS_SECRET is a secret.
 */

export type ParseResult<T> = { ok: true; value: T } | { ok: false; reason: string };

/** Placeholder written in apps/api/.env.example; the API refuses to start with it. */
export const EXAMPLE_JWT_ACCESS_SECRET = 'replace-with-a-random-string-of-at-least-32-characters';

/** 32 characters of a random base64url string carry about 190 bits, above HS256's 128-bit floor. */
export const MIN_JWT_SECRET_LENGTH = 32;

export function parseJwtSecret(value: string): ParseResult<string> {
  if (value === EXAMPLE_JWT_ACCESS_SECRET) {
    return {
      ok: false,
      reason: 'still has the example value; generate one with `pnpm setup:env --add-missing`',
    };
  }
  if (value.length < MIN_JWT_SECRET_LENGTH) {
    return { ok: false, reason: `must be at least ${MIN_JWT_SECRET_LENGTH} characters long` };
  }
  if (/\s/.test(value)) {
    return { ok: false, reason: 'must not contain whitespace' };
  }
  return { ok: true, value };
}

/**
 * APP_ORIGINS: comma-separated list of web origins allowed to call the cookie endpoints
 * (/auth/*), for example `http://localhost:3000,https://courthub.example`.
 *
 * Each entry must be exactly an origin (scheme, host and optional port): no path, no trailing
 * slash, no credentials. That is the form browsers send in the Origin header, so the check is a
 * plain string comparison.
 */
export function parseOriginList(value: string): ParseResult<string[]> {
  const entries = value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
  if (entries.length === 0) {
    return { ok: false, reason: 'must list at least one origin, e.g. http://localhost:3000' };
  }

  for (const entry of entries) {
    let url: URL;
    try {
      url = new URL(entry);
    } catch {
      return { ok: false, reason: `contains "${entry}", which is not a URL` };
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return { ok: false, reason: `contains "${entry}"; only http and https origins are allowed` };
    }
    if (url.origin !== entry) {
      return {
        ok: false,
        reason: `contains "${entry}"; write the origin only (scheme, host, port), e.g. "${url.origin}"`,
      };
    }
  }
  return { ok: true, value: [...new Set(entries)] };
}

/** Express' "trust proxy" setting: `false`, a number of hops, or a list of addresses/subnets. */
export type TrustProxySetting = false | number | string[];

const TRUST_PROXY_TOKEN = /^(loopback|linklocal|uniquelocal|[0-9a-f.:]+(\/\d{1,3})?)$/i;

/**
 * TRUST_PROXY decides which X-Forwarded-For entries Express believes when it computes the client
 * IP (used by the rate limiter and stored with each session).
 *
 * - `loopback` (default): trust a proxy on the same machine, which is how the Next.js server
 *   forwards /api/* in development. A client that connects directly cannot fake its IP.
 * - `false`: never trust X-Forwarded-For.
 * - a number: trust that many proxy hops.
 * - a comma-separated list: trust these addresses or subnets (`10.0.0.0/8`, `loopback`).
 *
 * `true` (trust everything) is refused: any client could then choose its own IP.
 */
export function parseTrustProxy(value: string): ParseResult<TrustProxySetting> {
  const trimmed = value.trim().toLowerCase();
  if (trimmed === 'false') {
    return { ok: true, value: false };
  }
  if (trimmed === 'true') {
    return {
      ok: false,
      reason: 'must not be "true" (any client could fake its IP); use "loopback" or a hop count',
    };
  }
  if (/^\d+$/.test(trimmed)) {
    return { ok: true, value: Number(trimmed) };
  }
  const entries = trimmed
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
  if (entries.length === 0 || !entries.every((entry) => TRUST_PROXY_TOKEN.test(entry))) {
    return {
      ok: false,
      reason: 'must be "false", a number of hops, or addresses/subnets such as "loopback"',
    };
  }
  return { ok: true, value: entries };
}
