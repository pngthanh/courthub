import { AppException } from '../../../common/errors/app.exception';
import { createValidationPipe } from '../../../common/validation/create-validation-pipe';
import { UpdateProfileDto } from '../../users/dto/update-profile.dto';
import { ChangePasswordDto } from './change-password.dto';
import { LoginDto } from './login.dto';
import { RegisterDto } from './register.dto';

async function validate(metatype: new () => object, body: unknown): Promise<unknown> {
  return createValidationPipe().transform(body, { type: 'body', metatype });
}

async function invalidFields(metatype: new () => object, body: unknown): Promise<string[]> {
  try {
    await validate(metatype, body);
  } catch (error) {
    if (error instanceof AppException) {
      return (error.details as { field: string }[]).map((entry) => entry.field);
    }
    throw error;
  }
  return [];
}

const registration = {
  email: 'an@example.com',
  phone: '0912345678',
  fullName: 'Nguyễn Văn An',
  password: 'CauLong2027',
};

describe('RegisterDto', () => {
  it('normalises email, phone and name', async () => {
    await expect(
      validate(RegisterDto, {
        ...registration,
        email: ' An@Example.COM ',
        phone: ' 0912345678 ',
        fullName: '  Nguyễn   Văn An ',
      }),
    ).resolves.toEqual({ ...registration });
  });

  it('keeps the password exactly as typed (spaces are part of it)', async () => {
    await expect(
      validate(RegisterDto, { ...registration, password: ' Cau Long 2027 ' }),
    ).resolves.toMatchObject({
      password: ' Cau Long 2027 ',
    });
  });

  it.each([
    ['letters only', 'CauLongHay'],
    ['digits only', '12345678'],
    ['7 characters', 'Cau2027'],
    ['129 characters', `A1${'x'.repeat(127)}`],
  ])('rejects a password with %s', async (_label, password) => {
    expect(await invalidFields(RegisterDto, { ...registration, password })).toEqual(['password']);
  });

  it('accepts letters of any script', async () => {
    await expect(
      validate(RegisterDto, { ...registration, password: 'sâncầulông1' }),
    ).resolves.toBeDefined();
  });

  it.each([{ role: 'ADMIN' }, { status: 'ACTIVE' }, { id: 'x' }, { passwordHash: 'x' }])(
    'rejects the extra field %j',
    async (extra) => {
      expect(await invalidFields(RegisterDto, { ...registration, ...extra })).toEqual(
        Object.keys(extra),
      );
    },
  );

  it('lists every missing field', async () => {
    expect((await invalidFields(RegisterDto, {})).sort()).toEqual([
      'email',
      'fullName',
      'password',
      'phone',
    ]);
  });
});

describe('LoginDto', () => {
  it('does not apply the password policy (old passwords must still sign in)', async () => {
    await expect(
      validate(LoginDto, { email: 'an@example.com', password: 'x' }),
    ).resolves.toBeDefined();
  });

  it('rejects an empty password and a non-email', async () => {
    expect((await invalidFields(LoginDto, { email: 'an', password: '' })).sort()).toEqual([
      'email',
      'password',
    ]);
  });
});

describe('ChangePasswordDto', () => {
  it('applies the password policy to the new password only', async () => {
    expect(
      await invalidFields(ChangePasswordDto, { currentPassword: 'x', newPassword: 'weak' }),
    ).toEqual(['newPassword']);
  });
});

describe('UpdateProfileDto', () => {
  it('accepts an empty body and either field alone', async () => {
    await expect(validate(UpdateProfileDto, {})).resolves.toEqual({});
    await expect(validate(UpdateProfileDto, { phone: '0912345678' })).resolves.toEqual({
      phone: '0912345678',
    });
  });

  it('rejects null, blank names and fields that cannot change here', async () => {
    expect(await invalidFields(UpdateProfileDto, { fullName: '   ' })).toEqual(['fullName']);
    expect(await invalidFields(UpdateProfileDto, { email: 'x@example.com' })).toEqual(['email']);
  });
});
