import { Body, Controller, Get, Header, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/auth/roles.decorator';
import { CommonErrors } from '../../common/errors/common-errors';
import { ApiAuthenticated } from '../../common/swagger/api-authenticated';
import { Role } from '../../generated/prisma/enums';
import { BookingHoursDto, QuoteDto, QuoteRequestDto } from './dto/quote.dto';
import { PricingErrors } from './pricing.errors';
import { QuoteService } from './quote.service';

/**
 * Price quotes for every signed-in role. They expose only what a customer sees when booking
 * (hours, duration limits, the price and the deposit), never the internal configuration.
 */
@ApiTags('Pricing')
@Roles(Role.CUSTOMER, Role.STAFF, Role.ADMIN)
@Controller('pricing')
export class PricingController {
  constructor(private readonly quotes: QuoteService) {}

  @Get('hours')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Opening hours and booking duration limits (for quote forms)' })
  @ApiOkResponse({ type: BookingHoursDto })
  @ApiAuthenticated({ error: PricingErrors.settingsMissing, summary: 'The seed has not run' })
  hours(): Promise<BookingHoursDto> {
    return this.quotes.hours();
  }

  @Post('quote')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Price of a time on one date',
    description:
      'For reference only: it holds no court and promises no free court. The booking module ' +
      'prices the booking again on the server when it is made. Checks the date (today to one ' +
      'year ahead), the half-hour grid, the opening hours and the duration limits; lead time, ' +
      'booking window and free courts are checked only when booking.',
  })
  @ApiOkResponse({ type: QuoteDto })
  @ApiAuthenticated(
    {
      error: CommonErrors.validationFailed,
      summary: 'Not a date, off the half-hour grid, end not after start',
      details: [{ field: 'endTime', messages: ['endTime must be after startTime'] }],
    },
    {
      error: PricingErrors.dateOutOfRange,
      summary: 'Before today or more than a year ahead',
      details: { earliestDate: '2027-01-05', latestDate: '2028-01-05' },
    },
    {
      error: PricingErrors.outsideOpeningHours,
      summary: 'Outside the opening hours',
      details: { openingHours: '05:00-23:00' },
    },
    {
      error: PricingErrors.durationOutOfRange,
      summary: 'Shorter or longer than allowed',
      details: { minDurationMinutes: 60, maxDurationMinutes: 180 },
    },
    {
      error: PricingErrors.priceTableIncomplete,
      summary: 'No price for part of the time (inconsistent data)',
      details: { dayTypes: ['WEEKDAY'], gaps: [{ startMinute: 960, endMinute: 990 }] },
    },
    {
      error: PricingErrors.priceTableInvalid,
      summary: 'Overlapping bands or an amount out of range (inconsistent data)',
      details: { dayType: 'WEEKDAY', reason: 'overlap' },
    },
    { error: PricingErrors.settingsMissing, summary: 'The seed has not run' },
  )
  quote(@Body() input: QuoteRequestDto): Promise<QuoteDto> {
    return this.quotes.quote(input);
  }
}
