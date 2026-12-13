import { Prisma, type PrismaClient } from '../../generated/prisma/client';
import { AppException } from '../errors/app.exception';
import { runInTransaction, type TransactionClient } from './run-in-transaction';

function postgresError(sqlState: string): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('Raw query failed', {
    code: 'P2010',
    clientVersion: '7.10.1',
    meta: { driverAdapterError: { name: 'DriverAdapterError', cause: { originalCode: sqlState } } },
  });
}

/**
 * A fake `$transaction` that runs the callback with a fake client and fails the first
 * `failures.length` attempts with the given errors.
 */
function fakePrisma(failures: Error[] = []) {
  const executeRaw = jest.fn().mockResolvedValue(1);
  const tx = { $executeRaw: executeRaw } as unknown as TransactionClient;
  let attempt = 0;

  const transaction = jest.fn(async (callback: (client: TransactionClient) => Promise<unknown>) => {
    const failure = failures[attempt];
    attempt += 1;
    const result = await callback(tx);
    if (failure !== undefined) {
      throw failure;
    }
    return result;
  });

  const prisma = { $transaction: transaction } as unknown as Pick<PrismaClient, '$transaction'>;
  return { prisma, transaction, executeRaw };
}

describe('runInTransaction (unit)', () => {
  it('returns the result of the work', async () => {
    const { prisma } = fakePrisma();

    await expect(runInTransaction(prisma, () => Promise.resolve('done'))).resolves.toBe('done');
  });

  it('sets lock_timeout before running the work', async () => {
    const { prisma, executeRaw } = fakePrisma();
    const work = jest.fn().mockResolvedValue(undefined);

    await runInTransaction(prisma, work, { lockTimeoutMs: 1500 });

    const [sqlParts, value] = executeRaw.mock.calls[0] as [TemplateStringsArray, string];
    expect(sqlParts.join('?')).toContain("set_config('lock_timeout'");
    expect(value).toBe('1500ms');
    expect(executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
      work.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('passes READ COMMITTED and the timeout to Prisma', async () => {
    const { prisma, transaction } = fakePrisma();

    await runInTransaction(prisma, () => Promise.resolve(), { timeoutMs: 4000 });

    expect(transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      timeout: 4000,
    });
  });

  it('retries after a deadlock and succeeds', async () => {
    const { prisma, transaction } = fakePrisma([postgresError('40P01')]);

    await expect(runInTransaction(prisma, () => Promise.resolve('ok'))).resolves.toBe('ok');
    expect(transaction).toHaveBeenCalledTimes(2);
  });

  it('gives up with 503 SERVICE_BUSY after the retries are used', async () => {
    const conflict = postgresError('40001');
    const { prisma, transaction } = fakePrisma([conflict, conflict, conflict]);

    const promise = runInTransaction(prisma, () => Promise.resolve(), { maxRetries: 2 });

    await expect(promise).rejects.toBeInstanceOf(AppException);
    await expect(promise).rejects.toMatchObject({ code: 'SERVICE_BUSY' });
    expect(transaction).toHaveBeenCalledTimes(3);
  });

  it('does not retry a lock timeout and reports SERVICE_BUSY at once', async () => {
    const { prisma, transaction } = fakePrisma([postgresError('55P03')]);

    await expect(runInTransaction(prisma, () => Promise.resolve())).rejects.toMatchObject({
      code: 'SERVICE_BUSY',
    });
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it('rethrows other errors untouched', async () => {
    const businessError = new Error('Court not found');
    const { prisma, transaction } = fakePrisma();

    await expect(runInTransaction(prisma, () => Promise.reject(businessError))).rejects.toBe(
      businessError,
    );
    expect(transaction).toHaveBeenCalledTimes(1);
  });
});
