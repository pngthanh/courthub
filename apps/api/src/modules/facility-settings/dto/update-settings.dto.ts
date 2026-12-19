import { applyDecorators } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsDivisibleBy,
  IsInt,
  IsISO8601,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { normalizeName, trimString } from '../../users/user-input';
import {
  FACILITY_ADDRESS_MAX_LENGTH,
  FACILITY_NAME_MAX_LENGTH,
  FACILITY_PHONE_MAX_LENGTH,
  FACILITY_PHONE_PATTERN,
  type NumericSetting,
  SETTINGS_LIMITS,
} from '../settings-rules';

/**
 * The field may be left out, but not sent as null: every setting is required in the database,
 * and null would otherwise be read as "no change" without telling the client.
 */
const Optional = (): PropertyDecorator =>
  ValidateIf((_object: object, value: unknown) => value !== undefined);

/** An optional whole number within the limits of SETTINGS_LIMITS (and its 30-minute step). */
function SettingNumber(
  name: NumericSetting,
  description: string,
  example: number,
): PropertyDecorator {
  const { min, max, step } = SETTINGS_LIMITS[name];
  return applyDecorators(
    ApiPropertyOptional({ description, minimum: min, maximum: max, multipleOf: step, example }),
    Optional(),
    IsInt(),
    Min(min),
    Max(max),
    ...(step > 1
      ? [IsDivisibleBy(step, { message: `${name} must be a multiple of ${step}` })]
      : []),
  );
}

/**
 * PATCH /admin/settings (API-47). Every field is optional: send only what changed. Limits are
 * checked per field here and between fields (e.g. minimum <= maximum duration) on the values the
 * settings will have after the change. `timezone` cannot be changed and is rejected like any
 * unknown field.
 */
export class UpdateSettingsDto {
  @ApiPropertyOptional({ example: 'CourtHub Ninh Kiều', maxLength: FACILITY_NAME_MAX_LENGTH })
  @Optional()
  @Transform(normalizeName)
  @IsString()
  @MinLength(1)
  @MaxLength(FACILITY_NAME_MAX_LENGTH)
  name?: string;

  @ApiPropertyOptional({
    example: '12 Nguyễn Văn Cừ, Ninh Kiều, Cần Thơ',
    maxLength: FACILITY_ADDRESS_MAX_LENGTH,
  })
  @Optional()
  @Transform(normalizeName)
  @IsString()
  @MinLength(1)
  @MaxLength(FACILITY_ADDRESS_MAX_LENGTH)
  address?: string;

  @ApiPropertyOptional({
    example: '0292 3888 999',
    maxLength: FACILITY_PHONE_MAX_LENGTH,
    description: 'Digits, spaces and + . ( ) -, at least six digits',
  })
  @Optional()
  @Transform(trimString)
  @IsString()
  @Matches(FACILITY_PHONE_PATTERN, {
    message: 'phone must contain at least 6 digits and only digits, spaces, +, ., (, ), -',
  })
  phone?: string;

  @SettingNumber('openMinute', 'Opening time in minutes after midnight, a multiple of 30', 300)
  openMinute?: number;

  @SettingNumber(
    'closeMinute',
    'Closing time in minutes after midnight, a multiple of 30; 1440 = 24:00',
    1380,
  )
  closeMinute?: number;

  @SettingNumber('minDurationMinutes', 'Shortest booking, a multiple of 30', 60)
  minDurationMinutes?: number;

  @SettingNumber('maxDurationMinutes', 'Longest booking, a multiple of 30', 180)
  maxDurationMinutes?: number;

  @SettingNumber(
    'minLeadMinutes',
    'Minimum time between now and the start of an online booking',
    30,
  )
  minLeadMinutes?: number;

  @SettingNumber('maxAdvanceDays', 'How many days ahead online bookings are allowed', 14)
  maxAdvanceDays?: number;

  @SettingNumber('maxPendingPerCustomer', 'Unpaid holds per customer at the same time', 2)
  maxPendingPerCustomer?: number;

  @SettingNumber('depositPercent', 'Deposit as a percentage of the total', 30)
  depositPercent?: number;

  @SettingNumber('holdMinutes', 'How long an unpaid hold keeps the court', 10)
  holdMinutes?: number;

  @SettingNumber(
    'cancelCutoffHours',
    'Customers may cancel until this many hours before the start',
    24,
  )
  cancelCutoffHours?: number;

  @SettingNumber('earlyCheckInMinutes', 'Check-in opens this many minutes before the start', 15)
  earlyCheckInMinutes?: number;

  @SettingNumber(
    'noShowGraceMinutes',
    'A booking becomes a no-show this many minutes after the start',
    15,
  )
  noShowGraceMinutes?: number;

  @ApiPropertyOptional({
    example: '2027-01-05T10:00:00.000Z',
    description:
      'updatedAt of the settings the form was loaded from. If someone saved in between, the ' +
      'change is refused with 409 instead of overwriting theirs.',
  })
  @Optional()
  @IsISO8601({ strict: true, strictSeparator: true })
  expectedUpdatedAt?: string;
}
