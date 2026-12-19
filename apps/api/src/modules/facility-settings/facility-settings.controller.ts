import { Body, Controller, Get, Header, Patch } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { Roles } from '../../common/auth/roles.decorator';
import { CommonErrors } from '../../common/errors/common-errors';
import { ApiAuthenticated } from '../../common/swagger/api-authenticated';
import { Role } from '../../generated/prisma/enums';
import { FacilitySettingsDto } from './dto/facility-settings.dto';
import { UpdateSettingsDto } from './dto/update-settings.dto';
import { SettingsErrors } from './facility-settings.errors';
import { FacilitySettingsService } from './facility-settings.service';

const NOT_ADMIN = { error: CommonErrors.forbidden, summary: 'Signed in, but not an Admin' };
const NOT_INITIALISED = { error: SettingsErrors.notInitialised, summary: 'The seed has not run' };

/** Facility settings (API-46, API-47), for Admins only. */
@ApiTags('Admin · Settings')
@Roles(Role.ADMIN)
@Controller('admin/settings')
export class FacilitySettingsController {
  constructor(private readonly settings: FacilitySettingsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Read the facility settings (API-46)' })
  @ApiOkResponse({ type: FacilitySettingsDto })
  @ApiAuthenticated(NOT_ADMIN, NOT_INITIALISED)
  get(): Promise<FacilitySettingsDto> {
    return this.settings.get();
  }

  @Patch()
  @ApiOperation({
    summary: 'Change the facility settings (API-47)',
    description:
      'Send only the fields that change, plus expectedUpdatedAt from the settings you edited. ' +
      'Existing bookings are never modified: a change of the opening hours is refused while ' +
      'future bookings fall outside the new hours (the answer lists them) or while the price ' +
      'table does not cover them. Sending the current values answers 200 without a write.',
  })
  @ApiOkResponse({ type: FacilitySettingsDto })
  @ApiAuthenticated(
    NOT_ADMIN,
    { error: SettingsErrors.notAdmin, summary: 'The Admin was demoted or locked meanwhile' },
    NOT_INITIALISED,
    {
      error: CommonErrors.validationFailed,
      summary: 'A value out of its limits, or fields that contradict each other',
      details: [
        {
          field: 'maxDurationMinutes',
          messages: ['maxDurationMinutes must not be less than minDurationMinutes'],
        },
      ],
    },
    {
      error: SettingsErrors.changedMeanwhile,
      summary: 'Someone saved after expectedUpdatedAt',
      details: { updatedAt: '2027-01-05T10:05:00.000Z' },
    },
    {
      error: SettingsErrors.openingHoursConflict,
      summary: 'Future bookings outside the new opening hours',
      details: {
        total: 1,
        bookings: [
          {
            id: '6b3a2f1e-9d4c-4e8b-a1f2-3c4d5e6f7a8b',
            code: 'CH7K2M9P4Q',
            courtName: 'Sân 1',
            startAt: '2027-01-10T15:00:00.000Z',
            endAt: '2027-01-10T16:30:00.000Z',
            status: 'CONFIRMED',
          },
        ],
      },
    },
    {
      error: SettingsErrors.priceTableIncomplete,
      summary: 'Some day type has no price for part of the new hours',
      details: { dayTypes: ['HOLIDAY'], openingHours: '05:00-24:00' },
    },
    { error: CommonErrors.serviceBusy, summary: 'The settings stayed locked too long; try again' },
  )
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() input: UpdateSettingsDto,
  ): Promise<FacilitySettingsDto> {
    return this.settings.update(actor.id, input);
  }
}
