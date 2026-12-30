import { createHash } from 'node:crypto';
import type { TransactionClient } from '../database/run-in-transaction';

/**
 * Idempotency keys (table idempotency_keys): a client that does not know whether a write went
 * through repeats it with the same key and gets the first answer back instead of a second write.
 *
 * - Scope: (user id, key). Two accounts never see each other's keys.
 * - The row is inserted in the same transaction as the business write and filled with the 2xx
 *   response before commit. A failed request rolls back both, so a committed key always carries
 *   a success to replay (CHECK idempotency_keys_response allows only 2xx).
 * - requestHash = SHA-256 (lower-case hex) of method, path and the normalised body. The same key
 *   with another request is refused instead of replaying an answer to a different question.
 * - Kept IDEMPOTENCY_TTL_HOURS; afterwards the key is free again and the expiry job deletes it.
 */

export const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';
/** Letters, digits, `-`, `_`; 16–64 characters (a UUID fits). Column: VARCHAR(64). */
export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
export const IDEMPOTENCY_TTL_HOURS = 24;

/** JSON with object keys sorted at every level, so equal payloads hash equally. */
export function canonicalJson(value: unknown): string {
  if (value === undefined) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
      .map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

export function requestHash(method: string, path: string, body: unknown): string {
  return createHash('sha256')
    .update(`${method.toUpperCase()} ${path}\n${canonicalJson(body)}`)
    .digest('hex');
}

export type KeyClaim =
  /** The key is ours for this transaction: process the request, then saveResponse(). */
  | { kind: 'claimed' }
  /** The same request already succeeded: answer with the stored response. */
  | { kind: 'replay'; status: number; body: unknown }
  /** The key was used for a different request. */
  | { kind: 'reused' };

interface StoredKey {
  request_hash: string;
  response_status: number | null;
  response_body: unknown;
  expired: boolean;
}

async function insertKey(
  tx: TransactionClient,
  userId: string,
  key: string,
  hash: string,
): Promise<boolean> {
  // ON CONFLICT DO NOTHING is the atomic "create if absent". SELECT … FOR UPDATE cannot lock a
  // row that does not exist yet, so two first attempts would both pass it. With the insert, a
  // second transaction using the same key waits for the first one (the unique index makes it
  // wait), then inserts if the first rolled back, or finds its committed row otherwise.
  const rows = await tx.$queryRaw<{ inserted: number }[]>`
    INSERT INTO idempotency_keys (user_id, key, request_hash, created_at, expires_at)
    VALUES (
      ${userId}::uuid, ${key}, ${hash}, clock_timestamp(),
      clock_timestamp() + make_interval(hours => ${IDEMPOTENCY_TTL_HOURS}::int)
    )
    ON CONFLICT (user_id, key) DO NOTHING
    RETURNING 1 AS inserted`;
  return rows.length === 1;
}

/**
 * Takes the key for this transaction (first in the global lock order), or reports a replay or a
 * reuse. Must run inside the transaction that does the write.
 */
export async function claimIdempotencyKey(
  tx: TransactionClient,
  userId: string,
  key: string,
  hash: string,
): Promise<KeyClaim> {
  // Two rounds at most: the stored row can be deleted between the failed insert and the read
  // (expired and cleaned up), in which case the insert is tried once more.
  for (let round = 0; round < 2; round += 1) {
    if (await insertKey(tx, userId, key, hash)) {
      return { kind: 'claimed' };
    }
    const rows = await tx.$queryRaw<StoredKey[]>`
      SELECT request_hash, response_status, response_body, expires_at <= clock_timestamp() AS expired
      FROM idempotency_keys
      WHERE user_id = ${userId}::uuid AND key = ${key}
      FOR UPDATE`;
    const stored = rows[0];
    if (stored === undefined) {
      continue;
    }
    if (stored.expired) {
      // The key outlived its TTL: it counts as unused. The row is locked, so replacing it here
      // cannot race with another request using the same key.
      await tx.$executeRaw`
        DELETE FROM idempotency_keys WHERE user_id = ${userId}::uuid AND key = ${key}`;
      continue;
    }
    if (stored.request_hash !== hash) {
      return { kind: 'reused' };
    }
    if (stored.response_status === null) {
      // Not possible for a committed row (the response is written before commit); treated as a
      // request still running rather than replaying nothing.
      throw new Error('Idempotency key without a stored response');
    }
    return { kind: 'replay', status: stored.response_status, body: stored.response_body };
  }
  throw new Error('Idempotency key could not be claimed');
}

/** Stores the 2xx response of a claimed key, in the transaction of the write. */
export async function saveIdempotentResponse(
  tx: TransactionClient,
  userId: string,
  key: string,
  status: number,
  body: unknown,
): Promise<void> {
  await tx.$executeRaw`
    UPDATE idempotency_keys
    SET response_status = ${status}::smallint, response_body = ${JSON.stringify(body)}::jsonb
    WHERE user_id = ${userId}::uuid AND key = ${key}`;
}

/**
 * Deletes up to `limit` expired keys, skipping rows a request holds right now. Returns how many
 * were deleted. Safe to run from several workers at once.
 */
export async function deleteExpiredKeys(tx: TransactionClient, limit: number): Promise<number> {
  return tx.$executeRaw`
    DELETE FROM idempotency_keys k
    USING (
      SELECT user_id, key FROM idempotency_keys
      WHERE expires_at <= clock_timestamp()
      ORDER BY expires_at
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    ) due
    WHERE k.user_id = due.user_id AND k.key = due.key`;
}
