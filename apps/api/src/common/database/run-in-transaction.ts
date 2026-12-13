import { setTimeout as sleep } from 'node:timers/promises';
import { HttpStatus } from '@nestjs/common';
import { Prisma, type PrismaClient } from '../../generated/prisma/client';
import { AppException } from '../errors/app.exception';
import { ErrorCode } from '../errors/error-code';
import {
  getPostgresErrorCode,
  isRetryableTransactionError,
  PostgresErrorCode,
} from './postgres-error';

export type TransactionClient = Prisma.TransactionClient;

export interface RunInTransactionOptions {
  /** How long one statement may wait for a row lock before giving up. Default: 3000 ms. */
  lockTimeoutMs?: number;
  /** Extra attempts after a deadlock or serialization failure. Default: 2 (3 attempts in total). */
  maxRetries?: number;
  /** Default: READ COMMITTED, PostgreSQL's default; correctness comes from explicit row locks. */
  isolationLevel?: Prisma.TransactionIsolationLevel;
  /** Upper bound for one attempt, after which Prisma rolls it back. Default: 10000 ms. */
  timeoutMs?: number;
}

const DEFAULT_OPTIONS: Required<RunInTransactionOptions> = {
  lockTimeoutMs: 3_000,
  maxRetries: 2,
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  timeoutMs: 10_000,
};

/** Short random pause before a retry so two conflicting requests do not collide again. */
function retryDelayMs(attempt: number): number {
  return (attempt + 1) * (20 + Math.floor(Math.random() * 40));
}

/**
 * Runs `work` inside one database transaction, the way every write in CourtHub must run.
 *
 * - `lock_timeout` is set with `SET LOCAL` semantics (it ends with the transaction), so a request
 *   never waits indefinitely for a row that another request holds.
 * - Deadlocks (40P01) and serialization failures (40001) roll the transaction back and run `work`
 *   again from the start, up to `maxRetries` times.
 * - A lock timeout, or a conflict that is still there after the retries, becomes
 *   `503 SERVICE_BUSY`. Retrying lowers the chance of that error; it never guarantees success.
 *
 * What this helper does not do:
 * - It does not order locks. Preventing deadlocks is the caller's job: every module takes row
 *   locks in the same global order (defined in the project design). The retry only recovers from
 *   the deadlocks that still happen.
 * - It does not make a request safe to repeat. A client that retries after SERVICE_BUSY or a
 *   lost response may run the write twice unless the endpoint is idempotent; idempotency keys
 *   are planned for the booking and payment modules and do not exist yet.
 *
 * Rules for `work`:
 * - It may run more than once, so it must only touch the database through `tx`.
 * - It must not call external services (payment gateway, e-mail): those happen before or after
 *   the transaction, never while locks are held.
 */
export async function runInTransaction<T>(
  prisma: Pick<PrismaClient, '$transaction'>,
  work: (tx: TransactionClient) => Promise<T>,
  options: RunInTransactionOptions = {},
): Promise<T> {
  const { lockTimeoutMs, maxRetries, isolationLevel, timeoutMs } = {
    ...DEFAULT_OPTIONS,
    ...options,
  };

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await prisma.$transaction(
        async (tx) => {
          // set_config(name, value, is_local = true) is the parameterised form of SET LOCAL.
          await tx.$executeRaw`SELECT set_config('lock_timeout', ${`${lockTimeoutMs}ms`}, true)`;
          return work(tx);
        },
        { isolationLevel, timeout: timeoutMs },
      );
    } catch (error) {
      const retryable = isRetryableTransactionError(error);
      if (retryable && attempt < maxRetries) {
        await sleep(retryDelayMs(attempt));
        continue;
      }
      if (retryable || getPostgresErrorCode(error) === PostgresErrorCode.LockNotAvailable) {
        throw new AppException(
          ErrorCode.ServiceBusy,
          'The resource is busy, please try again',
          HttpStatus.SERVICE_UNAVAILABLE,
        );
      }
      throw error;
    }
  }
}
