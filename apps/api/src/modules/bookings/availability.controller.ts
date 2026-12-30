import { Controller, Get, Header, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '../../common/auth/roles.decorator';
import { CommonErrors } from '../../common/errors/common-errors';
import { ApiAuthenticated } from '../../common/swagger/api-authenticated';
import { Role } from '../../generated/prisma/enums';
import { PricingErrors } from '../pricing/pricing.errors';
import { AvailabilityService } from './availability.service';
import { BookingErrors } from './bookings.errors';
import { AvailabilityDto, AvailabilityQueryDto } from './dto/availability.dto';

@ApiTags('Bookings')
@Roles(Role.CUSTOMER, Role.STAFF, Role.ADMIN)
@Controller('availability')
export class AvailabilityController {
  constructor(private readonly availability: AvailabilityService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Free time of the active courts on one date',
    description:
      'Information at the moment of reading: a slot shown free may be taken a second later. ' +
      'POST /bookings checks it again. Only free ranges are returned, never who booked or why ' +
      'a court is closed.',
  })
  @ApiOkResponse({ type: AvailabilityDto })
  @ApiAuthenticated(
    { error: CommonErrors.validationFailed, summary: 'Not a date, bad page or pageSize' },
    {
      error: BookingErrors.dateOutOfRange,
      summary: 'Before today or after the last bookable date',
      details: { earliestDate: '2027-01-05', latestDate: '2027-01-19' },
    },
    { error: PricingErrors.settingsMissing, summary: 'The seed has not run' },
  )
  get(@Query() query: AvailabilityQueryDto): Promise<AvailabilityDto> {
    return this.availability.availability(query);
  }
}
