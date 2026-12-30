import { ApiProperty } from '@nestjs/swagger';
import { IsUUID, Matches, Validate } from 'class-validator';
import { IsCalendarDate } from '../../courts/dto/calendar-date.validator';
import { HALF_HOUR } from '../../pricing/dto/quote.dto';

/**
 * What a customer chooses. Everything else (customer, contact, source, status, price, deposit,
 * terms, hold, author) comes from the account and the database; the global ValidationPipe
 * refuses any other field (whitelist + forbidNonWhitelisted), so a client cannot set them.
 */
export class CreateBookingDto {
  @ApiProperty({ format: 'uuid', example: '3a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d' })
  @IsUUID()
  courtId!: string;

  @ApiProperty({ example: '2027-01-06', description: 'Vietnam date' })
  @Validate(IsCalendarDate)
  date!: string;

  @ApiProperty({ example: '15:30', description: 'Vietnam time on the half hour' })
  @Matches(HALF_HOUR, { message: 'startTime must be HH:mm on the half hour' })
  startTime!: string;

  @ApiProperty({ example: '16:30', description: 'Vietnam time on the half hour; 24:00 = midnight' })
  @Matches(HALF_HOUR, { message: 'endTime must be HH:mm on the half hour (24:00 allowed)' })
  endTime!: string;

  @ApiProperty({
    example: '9c1f…',
    description:
      'fingerprint of the quote the customer confirmed (POST /pricing/quote); a different price or terms now gives 409 PRICE_CHANGED',
  })
  @Matches(/^[0-9a-f]{64}$/, {
    message: 'expectedFingerprint must be 64 lower-case hex characters',
  })
  expectedFingerprint!: string;
}
