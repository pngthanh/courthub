import { AppException } from '../../common/errors/app.exception';
import { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../prisma/prisma.service';
import { takenFieldsConflict, UsersService } from './users.service';

describe('takenFieldsConflict', () => {
  it('returns nothing when no field is taken', () => {
    expect(takenFieldsConflict({ email: false, phone: false })).toBeUndefined();
  });

  it.each([
    [{ email: true, phone: false }, 'EMAIL_TAKEN', ['email']],
    [{ email: false, phone: true }, 'PHONE_TAKEN', ['phone']],
    [{ email: true, phone: true }, 'EMAIL_TAKEN', ['email', 'phone']],
  ])('%j → %s listing %j', (taken, code, fields) => {
    const error = takenFieldsConflict(taken);
    expect(error).toBeInstanceOf(AppException);
    expect([error?.getStatus(), error?.code, error?.details]).toEqual([409, code, { fields }]);
  });
});

describe('UsersService', () => {
  function serviceWith(prisma: object): UsersService {
    return new UsersService(prisma as PrismaService);
  }

  it('reports which of email and phone other accounts use', async () => {
    const findMany = jest
      .fn()
      .mockResolvedValue([{ email: 'other@example.com', phone: '0912345678' }]);
    const service = serviceWith({ user: { findMany } });

    await expect(service.findTakenFields('an@example.com', '0912345678')).resolves.toEqual({
      email: false,
      phone: true,
    });
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { OR: [{ email: 'an@example.com' }, { phone: '0912345678' }] },
      }),
    );
  });

  it('excludes the user itself when checking a profile change', async () => {
    const findMany = jest.fn().mockResolvedValue([]);
    const service = serviceWith({ user: { findMany } });

    await service.findTakenFields(undefined, '0912345678', 'me');
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { OR: [{ phone: '0912345678' }], id: { not: 'me' } } }),
    );
  });

  it('does not query when there is nothing to check', async () => {
    const findMany = jest.fn();
    await expect(
      serviceWith({ user: { findMany } }).findTakenFields(undefined, undefined),
    ).resolves.toEqual({
      email: false,
      phone: false,
    });
    expect(findMany).not.toHaveBeenCalled();
  });

  it('turns a unique violation of a concurrent registration into EMAIL_TAKEN', async () => {
    // Same shape as the error Prisma 7 + @prisma/adapter-pg throws (seen in the e2e tests).
    const violation = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: '7.10.1',
      meta: {
        driverAdapterError: {
          name: 'DriverAdapterError',
          cause: {
            originalCode: '23505',
            kind: 'UniqueConstraintViolation',
            constraint: { index: 'users_email_key' },
          },
        },
      },
    });
    const tx = { user: { create: jest.fn().mockRejectedValue(violation) } };
    const service = serviceWith({});

    await expect(
      service.createCustomer(
        tx as never,
        { email: 'an@example.com', phone: '0912345678', fullName: 'An', passwordHash: 'h' },
        new Date(),
      ),
    ).rejects.toMatchObject({ code: 'EMAIL_TAKEN', details: { fields: ['email'] } });
  });

  it('always creates CUSTOMER accounts', async () => {
    const create = jest.fn().mockResolvedValue({});
    const now = new Date('2027-01-05T10:00:00Z');
    await serviceWith({}).createCustomer(
      { user: { create } } as never,
      { email: 'an@example.com', phone: '0912345678', fullName: 'An', passwordHash: 'h' },
      now,
    );
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ role: 'CUSTOMER', createdAt: now }) as object,
      }),
    );
  });

  it('refuses a password change when the hash changed since it was verified', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ password_hash: 'changed-meanwhile' }]),
      user: { update: jest.fn() },
    };
    await expect(
      serviceWith({}).changePassword(tx as never, 'me', 'verified', 'new'),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(tx.user.update).not.toHaveBeenCalled();
  });

  it('increases token_version together with the new hash', async () => {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([{ password_hash: 'verified' }]),
      user: { update: jest.fn().mockResolvedValue({}) },
    };
    await serviceWith({}).changePassword(tx as never, 'me', 'verified', 'new');
    expect(tx.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'me' },
        data: { passwordHash: 'new', tokenVersion: { increment: 1 } },
      }),
    );
  });

  it('writes only name and phone, and nothing at all for an empty change', async () => {
    const update = jest.fn().mockResolvedValue({});
    const findUnique = jest.fn().mockResolvedValue({ id: 'me' });
    const findMany = jest.fn().mockResolvedValue([]);
    const service = serviceWith({ user: { update, findUnique, findMany } });

    await service.updateProfile('me', {});
    expect(update).not.toHaveBeenCalled();
    expect(findUnique).toHaveBeenCalledTimes(1);

    const extra = { fullName: 'An', role: 'ADMIN' } as unknown as { fullName: string };
    await service.updateProfile('me', extra);
    expect(update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { fullName: 'An', phone: undefined } }),
    );
  });
});
