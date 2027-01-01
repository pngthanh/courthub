import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min, Validate } from 'class-validator';
import { PageInfoDto } from '../../../common/pagination/pagination';
import { IsCalendarDate } from '../../courts/dto/calendar-date.validator';

export const AVAILABILITY_MAX_PAGE_SIZE = 50;

function blankToUndefined({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.normalize('NFC').trim();
  return trimmed === '' ? undefined : trimmed;
}

export class AvailabilityQueryDto {
  @ApiProperty({ example: '2027-01-06', description: 'Vietnam date' })
  @Validate(IsCalendarDate)
  date!: string;

  @ApiPropertyOptional({ minimum: 1, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page = 1;

  @ApiPropertyOptional({ minimum: 1, maximum: AVAILABILITY_MAX_PAGE_SIZE, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(AVAILABILITY_MAX_PAGE_SIZE)
  pageSize = 20;

  /**
   * Since M7: only the active courts whose code or name contains this text (case-insensitive),
   * so a customer finds a court that is not on the first page without loading every page.
   * Omitted (or blank): every active court, as in M6.
   */
  @ApiPropertyOptional({
    description: 'Part of the court code or name, case-insensitive (since M7)',
    example: 'sân 5',
    maxLength: 50,
  })
  @IsOptional()
  @Transform(blankToUndefined)
  @IsString()
  @MaxLength(50)
  q?: string;
}

export class FreeRangeDto {
  @ApiProperty({ example: 900, description: 'Minutes after midnight, Vietnam time (inclusive)' })
  startMinute!: number;

  @ApiProperty({ example: 1080, description: 'Exclusive; 1440 = 24:00' })
  endMinute!: number;
}

export class CourtAvailabilityDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'C01' })
  code!: string;

  @ApiProperty({ example: 'Sân 1' })
  name!: string;

  @ApiProperty({
    type: [FreeRangeDto],
    description:
      'Bookable parts of the day: opening hours from the earliest allowed start, without maintenance and bookings that hold the court. Any slot inside one range that respects the duration limits can be booked (checked again when booking).',
  })
  freeRanges!: FreeRangeDto[];
}

export class AvailabilityDto {
  @ApiProperty({ example: '2027-01-06' })
  date!: string;

  @ApiProperty({ example: 300 })
  openMinute!: number;

  @ApiProperty({ example: 1380 })
  closeMinute!: number;

  @ApiProperty({ example: 30 })
  slotMinutes!: number;

  @ApiProperty({ example: 60 })
  minDurationMinutes!: number;

  @ApiProperty({ example: 180 })
  maxDurationMinutes!: number;

  @ApiProperty({
    example: '2027-01-05T04:00:00.000Z',
    description: 'Earliest start a booking may have now (lead time, half-hour grid)',
  })
  earliestStartAt!: string;

  @ApiProperty({ example: '2027-01-05', description: 'Today in Vietnam' })
  earliestDate!: string;

  @ApiProperty({
    example: '2027-01-19',
    description: 'Last bookable date (today + maxAdvanceDays)',
  })
  latestDate!: string;

  @ApiProperty({ type: [CourtAvailabilityDto], description: 'Active courts, in display order' })
  courts!: CourtAvailabilityDto[];

  @ApiProperty({ type: PageInfoDto })
  pagination!: PageInfoDto;

  @ApiProperty({ example: '2027-01-05T03:12:00.000Z', description: 'Database time of the answer' })
  serverTime!: string;
}
