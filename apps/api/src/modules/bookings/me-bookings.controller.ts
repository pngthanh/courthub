import { Controller, Get, Header, Param, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { Roles } from '../../common/auth/roles.decorator';
import { CommonErrors } from '../../common/errors/common-errors';
import { ParseUuidPipe } from '../../common/http/parse-uuid.pipe';
import { ApiAuthenticated } from '../../common/swagger/api-authenticated';
import { Role } from '../../generated/prisma/enums';
import { BookingErrors } from './bookings.errors';
import { BookingsService } from './bookings.service';
import { BookingDetailDto, BookingPageDto, ListMyBookingsQueryDto } from './dto/booking.dto';

/**
 * A customer's own bookings. Another customer's booking answers 404 like an unknown id, so ids
 * cannot be probed. Staff and admins use the front-desk module (later), not these routes.
 */
@ApiTags('Bookings')
@Roles(Role.CUSTOMER)
@Controller('me/bookings')
export class MeBookingsController {
  constructor(private readonly bookings: BookingsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'My bookings, newest start first' })
  @ApiOkResponse({ type: BookingPageDto })
  @ApiAuthenticated(
    { error: CommonErrors.validationFailed, summary: 'Bad page, pageSize or status' },
    { error: BookingErrors.notCustomer, summary: 'Not a customer account' },
  )
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListMyBookingsQueryDto,
  ): Promise<BookingPageDto> {
    return this.bookings.listMine(user.id, query);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'One of my bookings, with its status history' })
  @ApiOkResponse({ type: BookingDetailDto })
  @ApiAuthenticated(
    { error: BookingErrors.notCustomer, summary: 'Not a customer account' },
    { error: BookingErrors.bookingNotFound, summary: 'Unknown id, malformed id or not mine' },
  )
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', new ParseUuidPipe('Booking')) id: string,
  ): Promise<BookingDetailDto> {
    return this.bookings.getMine(user.id, id);
  }
}
