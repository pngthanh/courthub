import { Body, Controller, Header, Headers, HttpCode, HttpStatus, Post, Res } from '@nestjs/common';
import { ApiCreatedResponse, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { Roles } from '../../common/auth/roles.decorator';
import { CommonErrors } from '../../common/errors/common-errors';
import { toException } from '../../common/errors/error-definition';
import {
  IDEMPOTENCY_KEY_HEADER,
  IDEMPOTENCY_KEY_PATTERN,
  IDEMPOTENCY_TTL_HOURS,
} from '../../common/idempotency/idempotency-keys';
import { ApiAuthenticated } from '../../common/swagger/api-authenticated';
import { Role } from '../../generated/prisma/enums';
import { PricingErrors } from '../pricing/pricing.errors';
import { BookingErrors } from './bookings.errors';
import { BookingsService } from './bookings.service';
import { BookingDto } from './dto/booking.dto';
import { CreateBookingDto } from './dto/create-booking.dto';

/** Response header set on a replayed answer (same key, same request, already succeeded). */
export const REPLAYED_HEADER = 'Idempotent-Replayed';

@ApiTags('Bookings')
@Roles(Role.CUSTOMER)
@Controller('bookings')
export class BookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Book a court online (customer): the booking waits for its deposit',
    description:
      'Creates a PENDING_DEPOSIT booking with paidAmount 0, priced again on the server from the ' +
      'current settings, holidays and price list, and holds the court until holdExpiresAt ' +
      '(holdMinutes after the booking, never after the start). No payment is made here. ' +
      `Requires ${IDEMPOTENCY_KEY_HEADER}: repeating the same request with the same key within ` +
      `${IDEMPOTENCY_TTL_HOURS} hours returns the first answer (header ${REPLAYED_HEADER}: true) ` +
      'without a second booking; a failed request leaves no key behind and may be retried. ' +
      'Retry on a network error or 503 with the same key; use a new key for a new booking or ' +
      'after confirming a changed price (409 PRICE_CHANGED).',
  })
  @ApiHeader({
    name: IDEMPOTENCY_KEY_HEADER,
    required: true,
    description: '16–64 characters [A-Za-z0-9_-], one per booking intent (a UUID works)',
  })
  @ApiCreatedResponse({ type: BookingDto })
  @ApiAuthenticated(
    {
      error: CommonErrors.validationFailed,
      summary: 'Not a UUID or date, off the half-hour grid, end not after start, unknown field',
      details: [{ field: 'customerId', messages: ['property customerId should not exist'] }],
    },
    { error: BookingErrors.idempotencyKeyInvalid, summary: 'Missing or malformed key' },
    { error: BookingErrors.notCustomer, summary: 'Not a customer account' },
    { error: BookingErrors.courtNotFound, summary: 'No court with this id' },
    { error: BookingErrors.idempotencyKeyReused, summary: 'Same key, different request' },
    { error: BookingErrors.courtNotBookable, summary: 'The court is inactive' },
    { error: BookingErrors.courtUnderMaintenance, summary: 'Maintenance during the slot' },
    { error: BookingErrors.slotTaken, summary: 'Another booking holds the court' },
    {
      error: BookingErrors.priceChanged,
      summary: 'Price or terms changed since the quote: show details.quote, confirm again',
      details: { quote: { totalAmount: 100_000, fingerprint: '…' } },
    },
    {
      error: BookingErrors.pendingLimitReached,
      summary: 'Too many bookings waiting for a deposit',
      details: { limit: 2 },
    },
    {
      error: BookingErrors.tooSoon,
      summary: 'Start in the past or within the lead time',
      details: { earliestStartAt: '2027-01-05T04:00:00.000Z', minLeadMinutes: 30 },
    },
    {
      error: BookingErrors.dateOutOfRange,
      summary: 'Before today or after the last bookable date',
      details: { earliestDate: '2027-01-05', latestDate: '2027-01-19' },
    },
    { error: PricingErrors.outsideOpeningHours, summary: 'Outside the opening hours' },
    { error: PricingErrors.durationOutOfRange, summary: 'Shorter or longer than allowed' },
    { error: PricingErrors.priceTableIncomplete, summary: 'Part of the slot has no price' },
    {
      error: CommonErrors.serviceBusy,
      summary: 'A lock was held too long: retry with the same key',
    },
  )
  async create(
    @CurrentUser() user: AuthenticatedUser,
    @Headers(IDEMPOTENCY_KEY_HEADER.toLowerCase()) key: string | undefined,
    @Body() body: CreateBookingDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<BookingDto> {
    if (key === undefined || !IDEMPOTENCY_KEY_PATTERN.test(key)) {
      throw toException(BookingErrors.idempotencyKeyInvalid);
    }
    const result = await this.bookings.create(user.id, key, body);
    response.status(result.status);
    if (result.replayed) {
      response.setHeader(REPLAYED_HEADER, 'true');
    }
    return result.body;
  }
}
