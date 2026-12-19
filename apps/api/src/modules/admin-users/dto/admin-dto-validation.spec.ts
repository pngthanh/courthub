import type { ArgumentMetadata } from '@nestjs/common';
import { AppException } from '../../../common/errors/app.exception';
import { createValidationPipe } from '../../../common/validation/create-validation-pipe';
import { ChangeRoleDto } from './change-role.dto';
import { ChangeStatusDto } from './change-status.dto';
import { CreateStaffDto } from './create-staff.dto';
import { CustomerLookupQueryDto } from './customer-lookup.dto';
import { ListUsersQueryDto } from './list-users-query.dto';

function validate(
  metatype: new () => object,
  value: unknown,
  type: ArgumentMetadata['type'] = 'body',
): Promise<unknown> {
  return createValidationPipe().transform(value, { type, metatype });
}

async function invalidFields(
  metatype: new () => object,
  value: unknown,
  type: ArgumentMetadata['type'] = 'body',
): Promise<string[]> {
  try {
    await validate(metatype, value, type);
  } catch (error) {
    if (error instanceof AppException) {
      return (error.details as { field: string }[]).map((entry) => entry.field);
    }
    throw error;
  }
  return [];
}

describe('ListUsersQueryDto (API-42)', () => {
  it('defaults to page 1 of 20 without filters', async () => {
    await expect(validate(ListUsersQueryDto, {}, 'query')).resolves.toMatchObject({
      page: 1,
      pageSize: 20,
    });
  });

  it('converts query strings and normalises the search text', async () => {
    await expect(
      validate(
        ListUsersQueryDto,
        { page: '3', pageSize: '50', role: 'STAFF', status: 'LOCKED', q: '  Nguyễn  ' },
        'query',
      ),
    ).resolves.toMatchObject({
      page: 3,
      pageSize: 50,
      role: 'STAFF',
      status: 'LOCKED',
      q: 'Nguyễn',
    });
  });

  it('treats a blank search as no search', async () => {
    const query = (await validate(ListUsersQueryDto, { q: '   ' }, 'query')) as ListUsersQueryDto;
    expect(query.q).toBeUndefined();
  });

  it.each([
    [{ page: '0' }, 'page'],
    [{ page: '1.5' }, 'page'],
    [{ page: 'abc' }, 'page'],
    [{ pageSize: '101' }, 'pageSize'],
    [{ pageSize: '0' }, 'pageSize'],
    [{ role: 'OWNER' }, 'role'],
    [{ status: 'DELETED' }, 'status'],
    [{ q: 'x'.repeat(101) }, 'q'],
    [{ sort: 'email' }, 'sort'],
  ])('rejects %j', async (query, field) => {
    expect(await invalidFields(ListUsersQueryDto, query, 'query')).toEqual([field]);
  });
});

describe('CreateStaffDto (API-43)', () => {
  const staff = {
    email: 'nv@example.com',
    phone: '0912345678',
    fullName: 'Lê Thị Nhân',
    password: 'CauLong2027',
  };

  it('normalises like registration', async () => {
    await expect(
      validate(CreateStaffDto, { ...staff, email: ' NV@Example.com ', fullName: ' Lê  Thị Nhân ' }),
    ).resolves.toEqual(staff);
  });

  it('refuses a role field: this endpoint only creates STAFF', async () => {
    expect(await invalidFields(CreateStaffDto, { ...staff, role: 'ADMIN' })).toEqual(['role']);
  });

  it('applies the password rules of registration', async () => {
    expect(await invalidFields(CreateStaffDto, { ...staff, password: 'shortA1' })).toEqual([
      'password',
    ]);
  });
});

describe('ChangeRoleDto and ChangeStatusDto (API-44, API-45)', () => {
  it('accept the enum values', async () => {
    await expect(validate(ChangeRoleDto, { role: 'ADMIN' })).resolves.toEqual({ role: 'ADMIN' });
    await expect(validate(ChangeStatusDto, { status: 'LOCKED' })).resolves.toEqual({
      status: 'LOCKED',
    });
  });

  it('reject anything else and extra fields', async () => {
    expect(await invalidFields(ChangeRoleDto, { role: 'admin' })).toEqual(['role']);
    expect(await invalidFields(ChangeRoleDto, {})).toEqual(['role']);
    expect(await invalidFields(ChangeStatusDto, { status: 'BANNED' })).toEqual(['status']);
    expect(await invalidFields(ChangeStatusDto, { status: 'LOCKED', tokenVersion: 0 })).toEqual([
      'tokenVersion',
    ]);
  });
});

describe('CustomerLookupQueryDto (API-23)', () => {
  it('accepts a full phone number with surrounding spaces', async () => {
    await expect(
      validate(CustomerLookupQueryDto, { phone: ' 0912345678 ' }, 'query'),
    ).resolves.toEqual({ phone: '0912345678' });
  });

  it.each([{}, { phone: '091234' }, { phone: '%' }, { phone: '+84912345678' }])(
    'rejects %j: only an exact, complete number is looked up',
    async (query) => {
      expect(await invalidFields(CustomerLookupQueryDto, query, 'query')).toEqual(['phone']);
    },
  );
});
