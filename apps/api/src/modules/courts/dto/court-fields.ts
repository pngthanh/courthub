import { applyDecorators } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { normalizeName } from '../../users/user-input';
import {
  COURT_CODE_PATTERN,
  COURT_DESCRIPTION_MAX_LENGTH,
  COURT_NAME_MAX_LENGTH,
  normalizeCourtCode,
  normalizeOptionalText,
  SORT_ORDER_MAX,
} from '../court-rules';

/**
 * Optional in a PATCH: may be left out, but never sent as null (the column is required).
 * `IsOptional()` would let null through and read it as "no change".
 */
export const Omittable = (): PropertyDecorator =>
  ValidateIf((_object: object, value: unknown) => value !== undefined);

/** Present in a PATCH, null allowed (clears an optional column). */
export const OmittableOrNull = (): PropertyDecorator =>
  ValidateIf((_object: object, value: unknown) => value !== undefined && value !== null);

export function CourtCodeField(): PropertyDecorator {
  return applyDecorators(
    ApiProperty({
      example: 'C07',
      maxLength: 10,
      description: 'Letters, digits and "-", stored in upper case; cannot be changed later',
    }),
    Transform(normalizeCourtCode),
    IsString(),
    Matches(COURT_CODE_PATTERN, {
      message: 'code must be 1–10 letters, digits or "-", starting with a letter or digit',
    }),
  );
}

export function CourtNameField({ required }: { required: boolean }): PropertyDecorator {
  return applyDecorators(
    ApiProperty({ required, example: 'Sân 7', maxLength: COURT_NAME_MAX_LENGTH }),
    ...(required ? [] : [Omittable()]),
    Transform(normalizeName),
    IsString(),
    MinLength(1, { message: 'name must not be empty' }),
    MaxLength(COURT_NAME_MAX_LENGTH),
  );
}

export function CourtDescriptionField(): PropertyDecorator {
  return applyDecorators(
    ApiProperty({
      required: false,
      nullable: true,
      type: String,
      example: 'Sàn gỗ, gần cửa ra vào',
      maxLength: COURT_DESCRIPTION_MAX_LENGTH,
      description: 'Blank or null removes the description',
    }),
    Transform(normalizeOptionalText),
    OmittableOrNull(),
    IsString(),
    MaxLength(COURT_DESCRIPTION_MAX_LENGTH),
  );
}

export function SortOrderField({ required }: { required: boolean }): PropertyDecorator {
  return applyDecorators(
    ApiProperty({ required, example: 7, minimum: 0, maximum: SORT_ORDER_MAX }),
    ...(required ? [] : [Omittable()]),
    IsInt(),
    Min(0),
    Max(SORT_ORDER_MAX),
  );
}
