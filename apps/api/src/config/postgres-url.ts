export interface PostgresUrlParts {
  /** Host name as written in the URL (IPv6 addresses keep their brackets). */
  host: string;
  port: number;
  database: string;
  user: string;
}

export type PostgresUrlResult =
  { ok: true; parts: PostgresUrlParts } | { ok: false; reason: string };

export const POSTGRES_DEFAULT_PORT = 5432;

const SUPPORTED_PROTOCOLS = new Set(['postgresql:', 'postgres:']);

/**
 * `decodeURIComponent` throws URIError for a broken escape such as `%ZZ`, a truncated `%2` or a
 * byte that is not valid UTF-8 (`%FF`). This returns undefined instead, so a bad URL becomes a
 * validation message rather than an uncaught exception.
 */
function decodeUrlPart(value: string): string | undefined {
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

function invalidEncoding(part: string): PostgresUrlResult {
  return {
    ok: false,
    reason: `must use valid percent-encoding (%XX for UTF-8 bytes) in the ${part}`,
  };
}

/**
 * Checks a connection string against the form CourtHub supports:
 *
 *   postgresql://user[:password]@host[:port]/database[?options]
 *
 * Unix-socket connections and URLs without a user or database are not supported, because every
 * CourtHub environment (Docker, CI, hosting) connects over TCP with explicit credentials.
 *
 * The returned `reason` never contains the URL or any part of it, so it can be printed or logged
 * safely even when the URL holds a password.
 */
export function parsePostgresUrl(value: string): PostgresUrlResult {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return {
      ok: false,
      reason:
        'is not a valid URL; expected postgresql://user:password@host:port/database ' +
        'with a numeric port between 1 and 65535',
    };
  }

  if (!SUPPORTED_PROTOCOLS.has(url.protocol)) {
    return { ok: false, reason: 'must start with postgresql:// or postgres://' };
  }
  if (url.hostname === '') {
    return { ok: false, reason: 'must include a host name' };
  }

  const port = url.port === '' ? POSTGRES_DEFAULT_PORT : Number(url.port);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { ok: false, reason: 'must use a port between 1 and 65535' };
  }

  if (url.username === '') {
    return { ok: false, reason: 'must include a user name' };
  }
  const user = decodeUrlPart(url.username);
  if (user === undefined) {
    return invalidEncoding('user name');
  }
  // The password is never returned, but the PostgreSQL driver decodes it the same way when it
  // connects; checking it here turns a later URIError into a clear startup message.
  if (decodeUrlPart(url.password) === undefined) {
    return invalidEncoding('password');
  }

  const database = decodeUrlPart(url.pathname.replace(/^\//, ''));
  if (database === undefined) {
    return invalidEncoding('database name');
  }
  if (database === '' || database.includes('/')) {
    return { ok: false, reason: 'must include exactly one database name after the host' };
  }

  return {
    ok: true,
    parts: { host: url.hostname.toLowerCase(), port, database, user },
  };
}
