import {
  Body,
  Controller,
  Get,
  Header,
  HttpStatus,
  Param,
  ParseEnumPipe,
  Put,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { Roles } from '../../common/auth/roles.decorator';
import { AppException } from '../../common/errors/app.exception';
import { CommonErrors } from '../../common/errors/common-errors';
import { ErrorCode } from '../../common/errors/error-code';
import { ApiAuthenticated } from '../../common/swagger/api-authenticated';
import { DayType, Role } from '../../generated/prisma/enums';
import { PriceTableDto, SaveDayTypePricesDto } from './dto/price-table.dto';
import { PricingErrors } from './pricing.errors';
import { PriceTableService } from './price-table.service';

const NOT_ADMIN = { error: CommonErrors.forbidden, summary: 'Signed in, but not an Admin' };

/** The price list, for Admins only. */
@ApiTags('Admin · Prices')
@Roles(Role.ADMIN)
@Controller('admin/price-rules')
export class PriceTableController {
  constructor(private readonly prices: PriceTableService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Read the price list',
    description: 'Bands of every day type with their content version, and the opening hours.',
  })
  @ApiOkResponse({ type: PriceTableDto })
  @ApiAuthenticated(NOT_ADMIN, {
    error: PricingErrors.settingsMissing,
    summary: 'The seed has not run',
  })
  get(): Promise<PriceTableDto> {
    return this.prices.get();
  }

  @Put(':dayType')
  @ApiOperation({
    summary: 'Replace the bands of one day type',
    description:
      'All bands of the day type are replaced in one transaction, or nothing changes. Bands: ' +
      'half-hour grid, start < end ≤ 1440, no overlap, 1,000–10,000,000 đ per hour in steps of ' +
      '1,000. Together they must cover the opening hours (bands outside them are allowed). ' +
      'expectedVersion must be the version this editor loaded: any change since, including a ' +
      'removed band, answers 409 instead of being overwritten. The same bands answer 200.',
  })
  @ApiParam({ name: 'dayType', enum: DayType, enumName: 'DayType' })
  @ApiOkResponse({ type: PriceTableDto })
  @ApiAuthenticated(
    NOT_ADMIN,
    { error: PricingErrors.notAdmin, summary: 'The Admin lost the role meanwhile' },
    { error: PricingErrors.settingsMissing, summary: 'The seed has not run' },
    {
      error: CommonErrors.validationFailed,
      summary: 'A band off the grid, overlapping another, or with a wrong price',
      details: [{ field: 'bands.1.startMinute', messages: ['overlaps the band 00:00–16:00'] }],
    },
    {
      error: PricingErrors.priceTableChanged,
      summary: 'Someone saved this day type after the editor loaded it',
      details: { dayType: 'WEEKDAY', version: '…' },
    },
    {
      error: PricingErrors.priceTableIncomplete,
      summary: 'Part of the opening hours would have no price',
      details: {
        dayTypes: ['HOLIDAY'],
        openingHours: '05:00-23:00',
        gaps: [{ startMinute: 1320, endMinute: 1380 }],
      },
    },
    { error: CommonErrors.serviceBusy, summary: 'The settings stayed locked too long' },
  )
  save(
    @CurrentUser() actor: AuthenticatedUser,
    @Param(
      'dayType',
      new ParseEnumPipe(DayType, {
        exceptionFactory: () =>
          new AppException(
            ErrorCode.ValidationError,
            'Request validation failed',
            HttpStatus.BAD_REQUEST,
            [{ field: 'dayType', messages: ['dayType must be WEEKDAY, WEEKEND or HOLIDAY'] }],
          ),
      }),
    )
    dayType: DayType,
    @Body() input: SaveDayTypePricesDto,
  ): Promise<PriceTableDto> {
    return this.prices.save(actor.id, dayType, input);
  }
}
