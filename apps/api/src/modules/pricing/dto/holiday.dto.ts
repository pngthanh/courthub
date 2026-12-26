import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  Validate,
} from 'class-validator';
import { MAX_BUSINESS_YEAR, MIN_BUSINESS_YEAR } from '../../../common/time/vietnam-time';
import { IsCalendarDate } from '../../courts/dto/calendar-date.validator';
import { normalizeName } from '../../users/user-input';

export const HOLIDAY_NAME_MAX_LENGTH = 100;

export class HolidayDto {
  @ApiProperty({
    example: '2027-04-30',
    description: 'Vietnam calendar date (a DATE, not an instant)',
  })
  date!: string;

  @ApiProperty({ example: 'Ngày Giải phóng miền Nam' })
  name!: string;
}

export class HolidayYearDto {
  @ApiProperty({ example: 2027 })
  year!: number;

  @ApiProperty({ type: [HolidayDto], description: 'In date order' })
  items!: HolidayDto[];
}

export class HolidayYearQueryDto {
  @ApiPropertyOptional({
    example: 2027,
    description: 'Default: the current year in Vietnam',
    minimum: MIN_BUSINESS_YEAR,
    maximum: MAX_BUSINESS_YEAR,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(MIN_BUSINESS_YEAR)
  @Max(MAX_BUSINESS_YEAR)
  year?: number;
}

function HolidayNameField(): PropertyDecorator {
  return applyDecorators(
    ApiProperty({ example: 'Quốc khánh', maxLength: HOLIDAY_NAME_MAX_LENGTH }),
    Transform(normalizeName),
    IsString(),
    MinLength(1, { message: 'name must not be empty' }),
    MaxLength(HOLIDAY_NAME_MAX_LENGTH),
  );
}

export class CreateHolidayDto {
  @ApiProperty({
    example: '2027-09-02',
    description: 'YYYY-MM-DD, a real date (leap years checked)',
  })
  @Validate(IsCalendarDate)
  date!: string;

  @HolidayNameField()
  name!: string;
}

/** Only the name changes; to move a holiday, delete it and add the new date. */
export class RenameHolidayDto {
  @HolidayNameField()
  name!: string;
}
