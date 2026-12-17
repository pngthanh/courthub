import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import {
  EMAIL_MAX_LENGTH,
  FULL_NAME_MAX_LENGTH,
  normalizeEmail,
  normalizeName,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PHONE_PATTERN,
  trimString,
} from '../user-input';

/**
 * Field decorators for account data, so registration, profile update and password change apply
 * exactly the same rules (and document them the same way in Swagger).
 */

interface FieldOptions {
  /** Default true. An optional field may be left out, but when present it must be valid. */
  required?: boolean;
}

/** Marks the field optional for both class-validator and Swagger. */
function presence(required: boolean): PropertyDecorator[] {
  return required ? [] : [IsOptional()];
}

export function EmailField(): PropertyDecorator {
  return applyDecorators(
    ApiProperty({
      example: 'khach@example.com',
      maxLength: EMAIL_MAX_LENGTH,
      description: 'Stored in lower case',
    }),
    Transform(normalizeEmail),
    IsString(),
    MaxLength(EMAIL_MAX_LENGTH),
    IsEmail({}, { message: 'email must be a valid email address' }),
  );
}

export function FullNameField({ required = true }: FieldOptions = {}): PropertyDecorator {
  return applyDecorators(
    ApiProperty({
      required,
      example: 'Nguyễn Văn An',
      minLength: 1,
      maxLength: FULL_NAME_MAX_LENGTH,
      description: 'Spaces are trimmed and collapsed',
    }),
    ...presence(required),
    Transform(normalizeName),
    IsString(),
    MinLength(1, { message: 'fullName must not be empty' }),
    MaxLength(FULL_NAME_MAX_LENGTH),
  );
}

export function PhoneField({ required = true }: FieldOptions = {}): PropertyDecorator {
  return applyDecorators(
    ApiProperty({ required, example: '0912345678', pattern: PHONE_PATTERN.source }),
    ...presence(required),
    Transform(trimString),
    IsString(),
    Matches(PHONE_PATTERN, { message: 'phone must be 10 digits starting with 0' }),
  );
}

/** A new password (BR-30). Passwords are never trimmed: spaces are part of the secret. */
export function NewPasswordField(description: string): PropertyDecorator {
  return applyDecorators(
    ApiProperty({
      example: 'CauLong2027',
      minLength: PASSWORD_MIN_LENGTH,
      maxLength: PASSWORD_MAX_LENGTH,
      description: `${description}. At least ${PASSWORD_MIN_LENGTH} characters with letters and digits.`,
      format: 'password',
    }),
    IsString(),
    MinLength(PASSWORD_MIN_LENGTH),
    MaxLength(PASSWORD_MAX_LENGTH),
    Matches(/\p{L}/u, { message: 'password must contain a letter' }),
    Matches(/\p{Nd}/u, { message: 'password must contain a digit' }),
  );
}

/** A password that is only compared with the stored hash (login, current password). */
export function ExistingPasswordField(description: string): PropertyDecorator {
  return applyDecorators(
    ApiProperty({
      example: 'CauLong2027',
      maxLength: PASSWORD_MAX_LENGTH,
      description,
      format: 'password',
    }),
    IsString(),
    MinLength(1, { message: 'password must not be empty' }),
    MaxLength(PASSWORD_MAX_LENGTH),
  );
}
