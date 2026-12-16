import { Prisma } from '../../generated/prisma/client';

/** PostgreSQL SQLSTATE codes the application reacts to. */
export const PostgresErrorCode = {
  /** Another transaction changed the data we read (SERIALIZABLE / REPEATABLE READ). */
  SerializationFailure: '40001',
  /** PostgreSQL detected two transactions waiting on each other and aborted one of them. */
  DeadlockDetected: '40P01',
  /** `lock_timeout` expired while waiting for a row lock. */
  LockNotAvailable: '55P03',
  /** Used later for the anti double-booking EXCLUDE constraint (M5). */
  ExclusionViolation: '23P01',
  UniqueViolation: '23505',
} as const;

/** Prisma's own code for "write conflict or deadlock, please retry". */
const PRISMA_TRANSACTION_CONFLICT = 'P2034';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function sqlStateFromDriverAdapterError(value: unknown): string | undefined {
  if (!isRecord(value) || !isRecord(value.cause)) {
    return undefined;
  }
  const { originalCode } = value.cause;
  return typeof originalCode === 'string' ? originalCode : undefined;
}

/**
 * Finds the PostgreSQL SQLSTATE behind an error thrown by Prisma.
 *
 * With Prisma 7 and the pg driver adapter the database code is nested inside the error:
 * `PrismaClientKnownRequestError.meta.driverAdapterError.cause.originalCode` for queries, or a
 * bare `DriverAdapterError` when BEGIN/COMMIT itself fails. This shape was checked against a real
 * PostgreSQL in the integration tests (test/run-in-transaction.e2e-spec.ts).
 */
export function getPostgresErrorCode(error: unknown): string | undefined {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    const fromAdapter = sqlStateFromDriverAdapterError(error.meta?.driverAdapterError);
    if (fromAdapter !== undefined) {
      return fromAdapter;
    }
    if (error.code === PRISMA_TRANSACTION_CONFLICT) {
      return PostgresErrorCode.SerializationFailure;
    }
    return undefined;
  }

  if (isRecord(error) && error.name === 'DriverAdapterError') {
    return sqlStateFromDriverAdapterError(error);
  }

  return undefined;
}

/**
 * Name of the constraint or index a write violated, e.g. `users_email_key`.
 *
 * With the pg driver adapter Prisma reports it as `meta.driverAdapterError.cause.constraint.index`
 * (checked against a real PostgreSQL in test/auth.e2e-spec.ts); the name is read from the
 * PostgreSQL message as a fallback. Returns undefined for any other error.
 */
export function getViolatedConstraint(error: unknown): string | undefined {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    return undefined;
  }
  const adapterError = error.meta?.driverAdapterError;
  if (!isRecord(adapterError) || !isRecord(adapterError.cause)) {
    return undefined;
  }
  const { constraint, originalMessage } = adapterError.cause;
  if (isRecord(constraint) && typeof constraint.index === 'string') {
    return constraint.index;
  }
  if (typeof originalMessage === 'string') {
    return /constraint "([^"]+)"/.exec(originalMessage)?.[1];
  }
  return undefined;
}

/** Errors after which running the whole transaction again is safe and likely to succeed. */
export function isRetryableTransactionError(error: unknown): boolean {
  const code = getPostgresErrorCode(error);
  return (
    code === PostgresErrorCode.SerializationFailure || code === PostgresErrorCode.DeadlockDetected
  );
}
