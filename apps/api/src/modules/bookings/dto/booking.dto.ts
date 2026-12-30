import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { PageInfoDto, PageQueryDto } from '../../../common/pagination/pagination';
import { ActorType, BookingSource, BookingStatus, DayType } from '../../../generated/prisma/enums';
import { QuoteSegmentDto } from '../../pricing/dto/quote.dto';

export class BookingCourtDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'C01' })
  code!: string;

  @ApiProperty({ example: 'Sân 1' })
  name!: string;
}

/** Price detail stored with the booking; amounts never change after the booking is made. */
export class BookingPricingDto {
  @ApiProperty({
    enum: DayType,
    enumName: 'DayType',
    nullable: true,
    description: 'Null only for rows written without a snapshot (old test data)',
  })
  dayType!: DayType | null;

  @ApiProperty({ type: String, nullable: true, example: null })
  holidayName!: string | null;

  @ApiProperty({ type: Number, nullable: true, example: 30 })
  depositPercent!: number | null;

  @ApiProperty({ type: [QuoteSegmentDto] })
  segments!: QuoteSegmentDto[];
}

export class BookingDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ example: 'CH7K3M9Q2X', description: 'Code read out at the counter' })
  code!: string;

  @ApiProperty({ enum: BookingStatus, enumName: 'BookingStatus' })
  status!: BookingStatus;

  @ApiProperty({ enum: BookingSource, enumName: 'BookingSource' })
  source!: BookingSource;

  @ApiProperty({ type: BookingCourtDto })
  court!: BookingCourtDto;

  @ApiProperty({ example: '2027-01-06', description: 'Vietnam date of the start' })
  date!: string;

  @ApiProperty({ example: '15:30' })
  startTime!: string;

  @ApiProperty({ example: '16:30', description: '24:00 for a booking that ends at midnight' })
  endTime!: string;

  @ApiProperty({ example: '2027-01-06T08:30:00.000Z' })
  startAt!: string;

  @ApiProperty({ example: '2027-01-06T09:30:00.000Z' })
  endAt!: string;

  @ApiProperty({ example: 80_000 })
  totalAmount!: number;

  @ApiProperty({ example: 24_000 })
  depositAmount!: number;

  @ApiProperty({ example: 0, description: 'Collections minus refunds' })
  paidAmount!: number;

  @ApiProperty({ example: 80_000, description: 'totalAmount − paidAmount: what is still owed' })
  amountDue!: number;

  @ApiProperty({ example: 24_000, description: 'max(0, depositAmount − paidAmount)' })
  depositDue!: number;

  @ApiProperty({ type: BookingPricingDto })
  pricing!: BookingPricingDto;

  @ApiProperty({ example: '2027-01-05T08:30:00.000Z' })
  cancelDeadlineAt!: string;

  @ApiProperty({ example: 100 })
  refundPercent!: number;

  @ApiProperty({
    type: String,
    nullable: true,
    example: '2027-01-05T03:22:00.000Z',
    description: 'End of the hold of a booking waiting for its deposit',
  })
  holdExpiresAt!: string | null;

  @ApiProperty({
    description:
      'PENDING_DEPOSIT with serverTime < holdExpiresAt. False once the hold ran out, even before the expiry job marks the booking EXPIRED.',
  })
  holdActive!: boolean;

  @ApiProperty({ example: '2027-01-05T03:12:00.000Z' })
  createdAt!: string;

  @ApiProperty({
    example: '2027-01-05T03:12:00.000Z',
    description: 'Database time of this answer; clients count the hold down from it',
  })
  serverTime!: string;
}

export class BookingHistoryEntryDto {
  @ApiProperty({ enum: BookingStatus, enumName: 'BookingStatus', nullable: true })
  fromStatus!: BookingStatus | null;

  @ApiProperty({ enum: BookingStatus, enumName: 'BookingStatus' })
  toStatus!: BookingStatus;

  @ApiProperty({ enum: ActorType, enumName: 'ActorType' })
  actorType!: ActorType;

  @ApiProperty({ example: 'BOOKING_CREATED' })
  reasonCode!: string;

  @ApiProperty({ example: '2027-01-05T03:12:00.000Z' })
  at!: string;
}

export class BookingDetailDto extends BookingDto {
  @ApiProperty({ type: [BookingHistoryEntryDto], description: 'Oldest first' })
  history!: BookingHistoryEntryDto[];
}

export class BookingPageDto {
  @ApiProperty({ type: [BookingDto] })
  items!: BookingDto[];

  @ApiProperty({ type: PageInfoDto })
  pagination!: PageInfoDto;

  @ApiProperty({ example: '2027-01-05T03:12:00.000Z' })
  serverTime!: string;
}

export class ListMyBookingsQueryDto extends PageQueryDto {
  @ApiPropertyOptional({ enum: BookingStatus, enumName: 'BookingStatus' })
  @IsOptional()
  @IsEnum(BookingStatus)
  status?: BookingStatus;
}
