import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsString,
  Matches,
  ValidateNested,
} from 'class-validator';
import { DayType } from '../../../generated/prisma/enums';
import { MAX_BANDS_PER_DAY_TYPE, PRICE_PER_HOUR_MAX, PRICE_PER_HOUR_MIN } from '../price-bands';

export class PriceBandDto {
  @ApiProperty({ example: 960, description: 'Minutes after midnight, inclusive (16:00)' })
  @IsInt()
  startMinute!: number;

  @ApiProperty({ example: 1440, description: 'Minutes after midnight, exclusive (24:00)' })
  @IsInt()
  endMinute!: number;

  @ApiProperty({
    example: 100_000,
    minimum: PRICE_PER_HOUR_MIN,
    maximum: PRICE_PER_HOUR_MAX,
    multipleOf: 1000,
  })
  @IsInt()
  pricePerHour!: number;
}

export class DayTypePricesDto {
  @ApiProperty({ enum: DayType, enumName: 'DayType' })
  dayType!: DayType;

  @ApiProperty({
    example: '9f2c…',
    description: 'Content version; send it back as expectedVersion when saving this day type',
  })
  version!: string;

  @ApiProperty({ type: [PriceBandDto], description: 'In time order' })
  bands!: PriceBandDto[];
}

export class PriceTableDto {
  @ApiProperty({ example: 300, description: 'Current opening time (minutes after midnight)' })
  openMinute!: number;

  @ApiProperty({ example: 1380, description: 'Current closing time (minutes after midnight)' })
  closeMinute!: number;

  @ApiProperty({ type: [DayTypePricesDto], description: 'WEEKDAY, WEEKEND, HOLIDAY' })
  dayTypes!: DayTypePricesDto[];
}

/** Replaces every band of one day type in one transaction. */
export class SaveDayTypePricesDto {
  @ApiProperty({ description: 'The version of this day type the editor loaded' })
  @IsString()
  @Matches(/^[0-9a-f]{64}$/, { message: 'expectedVersion must be the version given by GET' })
  expectedVersion!: string;

  @ApiProperty({ type: [PriceBandDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'bands must contain at least one band' })
  @ArrayMaxSize(MAX_BANDS_PER_DAY_TYPE)
  @ValidateNested({ each: true })
  @Type(() => PriceBandDto)
  bands!: PriceBandDto[];
}
