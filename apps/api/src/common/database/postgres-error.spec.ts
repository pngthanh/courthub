import { Prisma } from '../../generated/prisma/client';
import { getPostgresErrorCode, isRetryableTransactionError } from './postgres-error';

/** Same shape as the errors Prisma 7 + @prisma/adapter-pg throws (verified in the e2e tests). */
function rawQueryError(sqlState: string): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(`Raw query failed. Code: \`${sqlState}\``, {
    code: 'P2010',
    clientVersion: '7.10.1',
    meta: {
      driverAdapterError: {
        name: 'DriverAdapterError',
        cause: { originalCode: sqlState, kind: 'postgres' },
      },
    },
  });
}

describe('getPostgresErrorCode', () => {
  it('reads the SQLSTATE nested in a Prisma known request error', () => {
    expect(getPostgresErrorCode(rawQueryError('55P03'))).toBe('55P03');
  });

  it('reads the SQLSTATE of a bare driver adapter error', () => {
    const error = { name: 'DriverAdapterError', cause: { originalCode: '40001' } };

    expect(getPostgresErrorCode(error)).toBe('40001');
  });

  it("treats Prisma's P2034 as a serialization failure", () => {
    const error = new Prisma.PrismaClientKnownRequestError('Write conflict', {
      code: 'P2034',
      clientVersion: '7.10.1',
    });

    expect(getPostgresErrorCode(error)).toBe('40001');
  });

  it('returns undefined for errors that do not come from PostgreSQL', () => {
    expect(getPostgresErrorCode(new Error('boom'))).toBeUndefined();
    expect(getPostgresErrorCode(null)).toBeUndefined();
  });
});

describe('isRetryableTransactionError', () => {
  it.each([
    ['deadlock', '40P01', true],
    ['serialization failure', '40001', true],
    ['lock timeout', '55P03', false],
    ['unique violation', '23505', false],
  ])('%s (%s) -> %s', (_name, sqlState, expected) => {
    expect(isRetryableTransactionError(rawQueryError(sqlState))).toBe(expected);
  });
});
