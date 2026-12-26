import type { ValidationError } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsEmail, IsInt, IsString, Min, ValidateNested } from 'class-validator';
import { AppException } from '../errors/app.exception';
import { createValidationPipe, flattenValidationErrors } from './create-validation-pipe';

class AddressDto {
  @IsString()
  city!: string;
}

class SampleDto {
  @IsEmail()
  email!: string;

  @IsInt()
  @Min(1)
  quantity!: number;

  @ValidateNested()
  @Type(() => AddressDto)
  address!: AddressDto;
}

async function validate(value: unknown): Promise<unknown> {
  return createValidationPipe().transform(value, { type: 'body', metatype: SampleDto });
}

async function validationError(value: unknown): Promise<AppException> {
  try {
    await validate(value);
  } catch (error) {
    if (error instanceof AppException) {
      return error;
    }
    throw error;
  }
  throw new Error('Expected validation to fail');
}

describe('flattenValidationErrors', () => {
  it('turns nested errors into dotted field paths', () => {
    const errors: ValidationError[] = [
      { property: 'email', constraints: { isEmail: 'email must be an email' }, children: [] },
      {
        property: 'address',
        children: [
          { property: 'city', constraints: { isString: 'city must be a string' }, children: [] },
        ],
      },
    ];

    expect(flattenValidationErrors(errors)).toEqual([
      { field: 'email', messages: ['email must be an email'] },
      { field: 'address.city', messages: ['city must be a string'] },
    ]);
  });
});

describe('createValidationPipe', () => {
  const valid = { email: 'an@example.com', quantity: 2, address: { city: 'Can Tho' } };

  it('returns an instance of the DTO for a valid payload', async () => {
    await expect(validate(valid)).resolves.toBeInstanceOf(SampleDto);
  });

  it('rejects invalid fields with VALIDATION_ERROR and one entry per field', async () => {
    const error = await validationError({ ...valid, email: 'nope', quantity: 0 });

    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.getStatus()).toBe(400);
    expect(error.details).toEqual([
      { field: 'email', messages: ['email must be an email'] },
      { field: 'quantity', messages: ['quantity must not be less than 1'] },
    ]);
  });

  it('rejects fields that the DTO does not declare', async () => {
    const error = await validationError({ ...valid, role: 'ADMIN' });

    expect(error.details).toEqual([
      { field: 'role', messages: ['property role should not exist'] },
    ]);
  });

  it('rejects a NUL character in any text, which PostgreSQL could not store', async () => {
    const error = await validationError({ ...valid, address: { city: 'Can\u0000Tho' } });

    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.getStatus()).toBe(400);
    expect(error.details).toEqual([
      { field: 'address.city', messages: ['address.city must not contain the NUL character'] },
    ]);
  });

  it('leaves path parameters to their own pipes', async () => {
    await expect(
      createValidationPipe().transform('a\u0000b', { type: 'param', metatype: String }),
    ).resolves.toBe('a\u0000b');
  });
});
