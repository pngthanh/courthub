import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { Roles } from '../../common/auth/roles.decorator';
import { CommonErrors } from '../../common/errors/common-errors';
import { ParseCalendarDatePipe } from '../../common/http/parse-calendar-date.pipe';
import { ApiAuthenticated } from '../../common/swagger/api-authenticated';
import { Role } from '../../generated/prisma/enums';
import {
  CreateHolidayDto,
  HolidayDto,
  HolidayYearDto,
  HolidayYearQueryDto,
  RenameHolidayDto,
} from './dto/holiday.dto';
import { HolidaysService } from './holidays.service';
import { PricingErrors } from './pricing.errors';

const NOT_ADMIN = { error: CommonErrors.forbidden, summary: 'Signed in, but not an Admin' };
const DEMOTED = { error: PricingErrors.notAdmin, summary: 'The Admin lost the role meanwhile' };
const NOT_FOUND = { error: PricingErrors.holidayNotFound, summary: 'No holiday on this date' };
const DATE_PARAM = { name: 'date', example: '2027-09-02', description: 'YYYY-MM-DD' };

/** Holidays (Vietnam calendar dates), for Admins only. */
@ApiTags('Admin · Holidays')
@Roles(Role.ADMIN)
@Controller('admin/holidays')
export class HolidaysController {
  constructor(private readonly holidays: HolidaysService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Holidays of one year' })
  @ApiOkResponse({ type: HolidayYearDto })
  @ApiAuthenticated(NOT_ADMIN, {
    error: CommonErrors.validationFailed,
    summary: 'Year out of range',
  })
  list(@Query() query: HolidayYearQueryDto): Promise<HolidayYearDto> {
    return this.holidays.list(query.year);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Add a holiday' })
  @ApiCreatedResponse({ type: HolidayDto })
  @ApiAuthenticated(
    NOT_ADMIN,
    DEMOTED,
    { error: CommonErrors.validationFailed, summary: 'Not a real date, or a blank name' },
    { error: PricingErrors.holidayExists, summary: 'A holiday exists on this date' },
    { error: CommonErrors.serviceBusy, summary: 'Locked too long' },
  )
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() input: CreateHolidayDto,
  ): Promise<HolidayDto> {
    return this.holidays.create(actor.id, input.date, input.name);
  }

  @Patch(':date')
  @ApiOperation({
    summary: 'Rename a holiday',
    description: 'To move it, delete it and add the new date.',
  })
  @ApiParam(DATE_PARAM)
  @ApiOkResponse({ type: HolidayDto })
  @ApiAuthenticated(NOT_ADMIN, DEMOTED, NOT_FOUND, {
    error: CommonErrors.validationFailed,
    summary: 'Blank or too long name',
  })
  rename(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('date', new ParseCalendarDatePipe('Holiday')) date: string,
    @Body() input: RenameHolidayDto,
  ): Promise<HolidayDto> {
    return this.holidays.rename(actor.id, date, input.name);
  }

  @Delete(':date')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Remove a holiday',
    description: 'Bookings already made keep the price they were made with.',
  })
  @ApiParam(DATE_PARAM)
  @ApiNoContentResponse({ description: 'Removed' })
  @ApiAuthenticated(NOT_ADMIN, DEMOTED, NOT_FOUND)
  async remove(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('date', new ParseCalendarDatePipe('Holiday')) date: string,
  ): Promise<void> {
    await this.holidays.remove(actor.id, date);
  }
}
