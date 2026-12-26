import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { Roles } from '../../common/auth/roles.decorator';
import { CommonErrors } from '../../common/errors/common-errors';
import { ParseUuidPipe } from '../../common/http/parse-uuid.pipe';
import { ApiAuthenticated } from '../../common/swagger/api-authenticated';
import { Role } from '../../generated/prisma/enums';
import { CourtErrors } from './courts.errors';
import { CreateMaintenanceDto } from './dto/create-maintenance.dto';
import { ListMaintenanceQueryDto } from './dto/list-maintenance-query.dto';
import { MaintenanceDto, MaintenancePageDto } from './dto/maintenance.dto';
import { MaintenanceService } from './maintenance.service';

const NOT_STAFF = { error: CommonErrors.forbidden, summary: 'Signed in as a customer' };
const NOT_ADMIN = { error: CommonErrors.forbidden, summary: 'Signed in, but not an Admin' };
const ACTOR_DEMOTED = { error: CourtErrors.notAdmin, summary: 'The Admin lost the role meanwhile' };
const BUSY = { error: CommonErrors.serviceBusy, summary: 'The court stayed locked too long' };

/**
 * Maintenance windows. Staff read them with the reason (they explain closures at the counter);
 * customers never see them. Only Admins schedule and cancel.
 */
@ApiTags('Admin · Maintenance')
@Roles(Role.STAFF, Role.ADMIN)
@Controller('admin/maintenances')
export class MaintenanceController {
  constructor(private readonly maintenance: MaintenanceService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'List maintenance windows',
    description: 'Newest first. `state` is evaluated with the database clock of the request.',
  })
  @ApiOkResponse({ type: MaintenancePageDto })
  @ApiAuthenticated(NOT_STAFF, { error: CommonErrors.validationFailed, summary: 'Invalid filter' })
  list(@Query() query: ListMaintenanceQueryDto): Promise<MaintenancePageDto> {
    return this.maintenance.list(query);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'One maintenance window' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: MaintenanceDto })
  @ApiAuthenticated(NOT_STAFF, {
    error: CourtErrors.maintenanceNotFound,
    summary: 'No such window',
  })
  get(@Param('id', new ParseUuidPipe('Maintenance')) id: string): Promise<MaintenanceDto> {
    return this.maintenance.get(id);
  }

  @Post()
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Schedule a maintenance window',
    description:
      'Half-hour grid, [startAt, endAt), up to 31 days, may cross midnight, starts no earlier ' +
      'than the current half hour and ends within a year. Adjacent windows are fine; windows of ' +
      'other courts are independent.',
  })
  @ApiCreatedResponse({ type: MaintenanceDto })
  @ApiAuthenticated(
    NOT_ADMIN,
    ACTOR_DEMOTED,
    { error: CourtErrors.courtNotFound, summary: 'No court with this id' },
    {
      error: CommonErrors.validationFailed,
      summary: 'Off the half-hour grid, end not after start, longer than 31 days',
      details: [{ field: 'endAt', messages: ['endAt must be after startAt'] }],
    },
    {
      error: CourtErrors.maintenanceInPast,
      summary: 'Starts before the current half hour',
      details: { earliestStartAt: '2027-01-05T03:30:00.000Z' },
    },
    {
      error: CourtErrors.maintenanceOverlap,
      summary: 'Another window of the court overlaps',
      details: {
        maintenances: [
          {
            id: '2a1d1a52-7c1f-4a5e-9d0e-1b2c3d4e5f60',
            startAt: '2027-01-10T01:00:00.000Z',
            endAt: '2027-01-10T03:00:00.000Z',
          },
        ],
      },
    },
    {
      error: CourtErrors.maintenanceBookingConflict,
      summary: 'Bookings hold the court during the window',
      details: { total: 1, bookings: [] },
    },
    BUSY,
  )
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() input: CreateMaintenanceDto,
  ): Promise<MaintenanceDto> {
    return this.maintenance.create(actor.id, input);
  }

  @Post(':id/cancel')
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Cancel a maintenance window',
    description:
      'Scheduled or in progress: cancelled now, the court is free again. Already cancelled: ' +
      '200 without a change. Already ended: 409, the history stays.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: MaintenanceDto })
  @ApiAuthenticated(
    NOT_ADMIN,
    ACTOR_DEMOTED,
    { error: CourtErrors.maintenanceNotFound, summary: 'No such window' },
    { error: CourtErrors.maintenanceEnded, summary: 'The window already ended' },
    BUSY,
  )
  cancel(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUuidPipe('Maintenance')) id: string,
  ): Promise<MaintenanceDto> {
    return this.maintenance.cancel(actor.id, id);
  }
}
