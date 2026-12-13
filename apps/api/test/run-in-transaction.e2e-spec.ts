import { PrismaPg } from '@prisma/adapter-pg';
import { runInTransaction } from '../src/common/database/run-in-transaction';
import { AppException } from '../src/common/errors/app.exception';
import { Prisma, PrismaClient } from '../src/generated/prisma/client';
import { createRunSchema, type RunSchema } from './support/test-database';

/**
 * Runs runInTransaction against a real PostgreSQL, because lock timeouts and deadlocks cannot be
 * simulated faithfully.
 *
 * Isolation: DATABASE_URL here is the checked TEST_DATABASE_URL (test/setup-env.ts). The tests
 * work in a schema created for this run only (test/support/test-database.ts), so two runs at the
 * same time do not collide and only this run's schema is dropped at the end.
 */

function createClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (connectionString === undefined) {
    throw new Error('DATABASE_URL must be set by test/setup-env.ts');
  }
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

/** Resolves for everyone once `parties` callers have arrived. */
function createBarrier(parties: number): { arrive: () => Promise<void> } {
  let arrived = 0;
  let release: () => void = () => undefined;
  const allArrived = new Promise<void>((resolve) => {
    release = resolve;
  });
  return {
    arrive: () => {
      arrived += 1;
      if (arrived === parties) {
        release();
      }
      return allArrived;
    },
  };
}

describe('runInTransaction with PostgreSQL (e2e)', () => {
  const prisma = createClient();
  // A second, independent connection pool plays "another request" holding locks.
  const otherRequest = createClient();
  let schema: RunSchema | undefined;
  /** `"<run schema>".counters`, inserted into queries as raw SQL (identifiers cannot be bound). */
  let counters: Prisma.Sql;

  async function readValue(id: number): Promise<number> {
    const rows = await prisma.$queryRaw<{ value: number }[]>`
      SELECT value FROM ${counters} WHERE id = ${id}`;
    return rows[0]?.value ?? Number.NaN;
  }

  beforeAll(async () => {
    schema = await createRunSchema(prisma);
    counters = Prisma.raw(`"${schema.name}".counters`);
    await prisma.$executeRaw`
      CREATE TABLE ${counters} (id integer PRIMARY KEY, value integer NOT NULL)`;
    await prisma.$executeRaw`INSERT INTO ${counters} (id, value) VALUES (1, 0), (2, 0)`;
  });

  beforeEach(async () => {
    await prisma.$executeRaw`UPDATE ${counters} SET value = 0`;
  });

  afterAll(async () => {
    try {
      await schema?.drop();
    } finally {
      await Promise.all([prisma.$disconnect(), otherRequest.$disconnect()]);
    }
  });

  it('commits the work', async () => {
    await runInTransaction(prisma, async (tx) => {
      await tx.$executeRaw`UPDATE ${counters} SET value = value + 1 WHERE id = 1`;
    });

    expect(await readValue(1)).toBe(1);
  });

  it('rolls everything back when the work throws', async () => {
    const failure = new Error('business rule violated');

    await expect(
      runInTransaction(prisma, async (tx) => {
        await tx.$executeRaw`UPDATE ${counters} SET value = value + 1 WHERE id = 1`;
        throw failure;
      }),
    ).rejects.toBe(failure);

    expect(await readValue(1)).toBe(0);
  });

  it('applies lock_timeout only inside the transaction', async () => {
    const inside = await runInTransaction(
      prisma,
      (tx) => tx.$queryRaw<{ lock_timeout: string }[]>`SHOW lock_timeout`,
      { lockTimeoutMs: 250 },
    );

    expect(inside[0]?.lock_timeout).toBe('250ms');
  });

  it('returns SERVICE_BUSY quickly when a row stays locked by another request', async () => {
    let releaseLock: () => void = () => undefined;
    const lockHeld = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    let lockAcquired: () => void = () => undefined;
    const acquired = new Promise<void>((resolve) => {
      lockAcquired = resolve;
    });

    const holder = otherRequest.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM ${counters} WHERE id = 1 FOR UPDATE`;
        lockAcquired();
        await lockHeld;
      },
      { timeout: 15_000 },
    );

    try {
      await acquired;

      const startedAt = Date.now();
      const attempt = runInTransaction(
        prisma,
        (tx) => tx.$queryRaw`SELECT id FROM ${counters} WHERE id = 1 FOR UPDATE`,
        { lockTimeoutMs: 300 },
      );

      await expect(attempt).rejects.toBeInstanceOf(AppException);
      await expect(attempt).rejects.toMatchObject({ code: 'SERVICE_BUSY' });
      expect(Date.now() - startedAt).toBeLessThan(3_000);
    } finally {
      // Runs even when an assertion above fails, so the other transaction never stays open
      // until its timeout and the next tests are not blocked by its row lock.
      releaseLock();
      await holder;
    }
  });

  it('retries the victim of a deadlock so both requests succeed', async () => {
    // Two requests lock the same two rows in opposite order: a textbook deadlock.
    // PostgreSQL aborts one of them (40P01); runInTransaction runs it again.
    const barrier = createBarrier(2);
    const attempts = { first: 0, second: 0 };

    const first = runInTransaction(prisma, async (tx) => {
      attempts.first += 1;
      await tx.$executeRaw`UPDATE ${counters} SET value = value + 1 WHERE id = 1`;
      if (attempts.first === 1) await barrier.arrive();
      await tx.$executeRaw`UPDATE ${counters} SET value = value + 1 WHERE id = 2`;
    });
    const second = runInTransaction(otherRequest, async (tx) => {
      attempts.second += 1;
      await tx.$executeRaw`UPDATE ${counters} SET value = value + 1 WHERE id = 2`;
      if (attempts.second === 1) await barrier.arrive();
      await tx.$executeRaw`UPDATE ${counters} SET value = value + 1 WHERE id = 1`;
    });

    await Promise.all([first, second]);

    expect(attempts.first + attempts.second).toBe(3);
    expect(await readValue(1)).toBe(2);
    expect(await readValue(2)).toBe(2);
  });

  it('reports SERVICE_BUSY instead of retrying when retries are disabled', async () => {
    const barrier = createBarrier(2);
    const attempts = { first: 0, second: 0 };

    const results = await Promise.allSettled([
      runInTransaction(
        prisma,
        async (tx) => {
          attempts.first += 1;
          await tx.$executeRaw`UPDATE ${counters} SET value = value + 1 WHERE id = 1`;
          if (attempts.first === 1) await barrier.arrive();
          await tx.$executeRaw`UPDATE ${counters} SET value = value + 1 WHERE id = 2`;
        },
        { maxRetries: 0 },
      ),
      runInTransaction(
        otherRequest,
        async (tx) => {
          attempts.second += 1;
          await tx.$executeRaw`UPDATE ${counters} SET value = value + 1 WHERE id = 2`;
          if (attempts.second === 1) await barrier.arrive();
          await tx.$executeRaw`UPDATE ${counters} SET value = value + 1 WHERE id = 1`;
        },
        { maxRetries: 0 },
      ),
    ]);

    const rejected = results.filter((result) => result.status === 'rejected');
    expect(rejected).toHaveLength(1);
    expect(rejected[0]?.reason).toMatchObject({ code: 'SERVICE_BUSY' });
    expect(attempts.first + attempts.second).toBe(2);
  });
});
