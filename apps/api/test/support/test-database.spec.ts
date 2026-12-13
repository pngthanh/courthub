import type { PrismaClient } from '../../src/generated/prisma/client';
import {
  assertSafeTestDatabaseUrl,
  createRunSchema,
  createRunSchemaName,
  UnsafeTestDatabaseError,
} from './test-database';

const APP_URL = 'postgresql://courthub:app-pass@localhost:5433/courthub?schema=public';
const TEST_URL = 'postgresql://courthub:app-pass@localhost:5433/courthub_test?schema=public';

function captureError(action: () => unknown): Error {
  try {
    action();
  } catch (error) {
    if (error instanceof Error) {
      return error;
    }
  }
  throw new Error('Expected the action to throw an Error');
}

describe('assertSafeTestDatabaseUrl', () => {
  it('accepts a separate database whose name ends with _test', () => {
    expect(assertSafeTestDatabaseUrl(TEST_URL, APP_URL)).toBe(TEST_URL);
  });

  it('accepts a test database when DATABASE_URL is not set (CI)', () => {
    expect(assertSafeTestDatabaseUrl(TEST_URL, undefined)).toBe(TEST_URL);
  });

  it.each([[undefined], [''], ['   ']])(
    'refuses to run without TEST_DATABASE_URL (%p)',
    (value) => {
      const error = captureError(() => assertSafeTestDatabaseUrl(value, APP_URL));

      expect(error).toBeInstanceOf(UnsafeTestDatabaseError);
      expect(error.message).toContain('TEST_DATABASE_URL is not set');
    },
  );

  it('refuses a database whose name does not end with _test', () => {
    expect(() => assertSafeTestDatabaseUrl(APP_URL, undefined)).toThrow(
      /ends with "_test" \(found "courthub"\)/,
    );
  });

  it.each([
    ['the exact same URL', 'postgresql://courthub:x@localhost:5433/courthub_test'],
    ['localhost written as 127.0.0.1', 'postgresql://other:y@127.0.0.1:5433/courthub_test'],
  ])('refuses %s as DATABASE_URL', (_case, appUrl) => {
    expect(() =>
      assertSafeTestDatabaseUrl('postgresql://courthub:x@localhost:5433/courthub_test', appUrl),
    ).toThrow(/point to the same database/);
  });

  it('treats a missing port as 5432 when comparing', () => {
    expect(() =>
      assertSafeTestDatabaseUrl(
        'postgresql://u:p@localhost/courthub_test',
        'postgresql://u:p@localhost:5432/courthub_test',
      ),
    ).toThrow(/same database/);
  });

  it('allows the same database name on another server', () => {
    const appUrl = 'postgresql://u:p@db.internal:5432/courthub_test';

    expect(assertSafeTestDatabaseUrl(TEST_URL, appUrl)).toBe(TEST_URL);
  });

  it('turns a broken percent-escape into UnsafeTestDatabaseError, not URIError', () => {
    const error = captureError(() =>
      assertSafeTestDatabaseUrl('postgresql://courthub:Hidden-99@localhost/demo%FF_test', APP_URL),
    );

    expect(error).toBeInstanceOf(UnsafeTestDatabaseError);
    expect(error.message).toContain('TEST_DATABASE_URL must use valid percent-encoding');
    expect(error.message).not.toMatch(/Hidden-99|demo%FF/);
  });

  it('rejects a malformed TEST_DATABASE_URL without printing the password', () => {
    const error = captureError(() =>
      assertSafeTestDatabaseUrl('postgresql://courthub:Hidden#99@localhost:99999/x_test', APP_URL),
    );

    expect(error.message).toContain('TEST_DATABASE_URL is not a valid URL');
    expect(error.message).not.toContain('Hidden#99');
  });
});

describe('createRunSchemaName', () => {
  it('produces safe, unique identifiers', () => {
    const names = Array.from({ length: 200 }, () => createRunSchemaName());

    expect(new Set(names).size).toBe(200);
    for (const name of names) {
      expect(name).toMatch(/^e2e_[a-z0-9]+_[a-f0-9]{8}$/);
    }
  });
});

describe('createRunSchema', () => {
  function fakePrisma(database: string) {
    const executeRawUnsafe = jest.fn().mockResolvedValue(0);
    const prisma = {
      $queryRaw: jest.fn().mockResolvedValue([{ name: database }]),
      $executeRawUnsafe: executeRawUnsafe,
    } as unknown as Pick<PrismaClient, '$queryRaw' | '$executeRawUnsafe'>;
    return { prisma, executeRawUnsafe };
  }

  it('refuses to run DDL when the live database is not a test database', async () => {
    const { prisma, executeRawUnsafe } = fakePrisma('courthub');

    await expect(createRunSchema(prisma)).rejects.toBeInstanceOf(UnsafeTestDatabaseError);
    expect(executeRawUnsafe).not.toHaveBeenCalled();
  });

  it('creates a new schema without IF NOT EXISTS and drops only that schema, once', async () => {
    const { prisma, executeRawUnsafe } = fakePrisma('courthub_test');

    const schema = await createRunSchema(prisma);
    await schema.drop();
    await schema.drop();

    expect(executeRawUnsafe.mock.calls).toEqual([
      [`CREATE SCHEMA "${schema.name}"`],
      [`DROP SCHEMA "${schema.name}" CASCADE`],
    ]);
  });
});
