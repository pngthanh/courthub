import { ApiProperty } from '@nestjs/swagger';
import { Matches, Validate } from 'class-validator';
import { DayType } from '../../../generated/prisma/enums';
import { IsCalendarDate } from '../../courts/dto/calendar-date.validator';

/** "HH:mm" on the half hour, 00:00–24:00. */
export const HALF_HOUR = /^(?:(?:[01]\d|2[0-3]):(?:00|30)|24:00)$/;

export class QuoteRequestDto {
  @ApiProperty({ example: '2027-01-06', description: 'Vietnam date' })
  @Validate(IsCalendarDate)
  date!: string;

  @ApiProperty({ example: '15:30', description: 'Vietnam time on the half hour' })
  @Matches(HALF_HOUR, { message: 'startTime must be HH:mm on the half hour' })
  startTime!: string;

  @ApiProperty({ example: '16:30', description: 'Vietnam time on the half hour; 24:00 = midnight' })
  @Matches(HALF_HOUR, { message: 'endTime must be HH:mm on the half hour (24:00 allowed)' })
  endTime!: string;
}

export class QuoteSegmentDto {
  @ApiProperty({ example: '2027-01-06T08:30:00.000Z' })
  startAt!: string;

  @ApiProperty({ example: '2027-01-06T09:00:00.000Z' })
  endAt!: string;

  @ApiProperty({ example: 60_000 })
  pricePerHour!: number;

  @ApiProperty({ example: 30_000, description: 'minutes × pricePerHour ÷ 60' })
  amount!: number;
}

export class BookingTermsDto {
  @ApiProperty({ example: 10, description: 'How long a new booking waits for its deposit' })
  holdMinutes!: number;

  @ApiProperty({
    example: '2027-01-05T08:30:00.000Z',
    description: 'Start − cancellation cut-off; may already be past for a booking that starts soon',
  })
  cancelDeadlineAt!: string;

  @ApiProperty({
    example: 100,
    description: 'Share of the amount paid refunded before the deadline',
  })
  refundPercent!: number;
}

export class QuoteDto {
  @ApiProperty({ example: '2027-01-06' })
  date!: string;

  @ApiProperty({ enum: DayType, enumName: 'DayType', example: DayType.WEEKDAY })
  dayType!: DayType;

  @ApiProperty({ example: null, nullable: true, type: String, description: 'Name of the holiday' })
  holidayName!: string | null;

  @ApiProperty({ example: '2027-01-06T08:30:00.000Z' })
  startAt!: string;

  @ApiProperty({ example: '2027-01-06T09:30:00.000Z' })
  endAt!: string;

  @ApiProperty({ example: 60 })
  durationMinutes!: number;

  @ApiProperty({ type: [QuoteSegmentDto] })
  segments!: QuoteSegmentDto[];

  @ApiProperty({ example: 80_000 })
  totalAmount!: number;

  @ApiProperty({ example: 30 })
  depositPercent!: number;

  @ApiProperty({ example: 24_000, description: 'min(total, ceil(total × percent / 100, 1000 đ))' })
  depositAmount!: number;

  @ApiProperty({ example: 56_000 })
  remainingAmount!: number;

  @ApiProperty({ example: '2027-01-05T03:12:00.000Z', description: 'Database time of the quote' })
  quotedAt!: string;

  @ApiProperty({ type: BookingTermsDto, description: 'Terms a booking of this slot gets (M6)' })
  terms!: BookingTermsDto;

  @ApiProperty({
    example: '0f4c…',
    description:
      'SHA-256 of the price and terms shown; send it as expectedFingerprint when booking (M6)',
  })
  fingerprint!: string;
}

export class BookingHoursDto {
  @ApiProperty({ example: 'Asia/Ho_Chi_Minh' })
  timezone!: string;

  @ApiProperty({ example: 300 })
  openMinute!: number;

  @ApiProperty({ example: 1380 })
  closeMinute!: number;

  @ApiProperty({ example: 60 })
  minDurationMinutes!: number;

  @ApiProperty({ example: 180 })
  maxDurationMinutes!: number;

  @ApiProperty({ example: 30 })
  slotMinutes!: number;

  @ApiProperty({ example: '2027-01-05', description: 'Today in Vietnam (database clock)' })
  today!: string;
}
