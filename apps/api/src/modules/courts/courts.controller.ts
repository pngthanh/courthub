import {
  Body,
  Controller,
  Get,
  Header,
  Param,
  Patch,
  Post,
  Query,
  HttpCode,
  HttpStatus,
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
import { CourtsService } from './courts.service';
import { ChangeCourtStatusDto } from './dto/change-court-status.dto';
import { CourtDto, CourtPageDto } from './dto/court.dto';
import { CreateCourtDto } from './dto/create-court.dto';
import { ListCourtsQueryDto } from './dto/list-courts-query.dto';
import { UpdateCourtDto } from './dto/update-court.dto';

const NOT_STAFF = { error: CommonErrors.forbidden, summary: 'Signed in as a customer' };
const NOT_ADMIN = { error: CommonErrors.forbidden, summary: 'Signed in, but not an Admin' };
const ACTOR_DEMOTED = { error: CourtErrors.notAdmin, summary: 'The Admin lost the role meanwhile' };
const NOT_FOUND = { error: CourtErrors.courtNotFound, summary: 'No court with this id' };
const BUSY = { error: CommonErrors.serviceBusy, summary: 'The court stayed locked too long' };
const INVALID = { error: CommonErrors.validationFailed, summary: 'Invalid or unknown field' };

/** Courts: staff read them (schedule, counter); only Admins change them. */
@ApiTags('Admin · Courts')
@Roles(Role.STAFF, Role.ADMIN)
@Controller('admin/courts')
export class CourtsController {
  constructor(private readonly courts: CourtsService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'List courts', description: 'Ordered by sort order, then code.' })
  @ApiOkResponse({ type: CourtPageDto })
  @ApiAuthenticated(NOT_STAFF, INVALID)
  list(@Query() query: ListCourtsQueryDto): Promise<CourtPageDto> {
    return this.courts.list(query);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'One court' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: CourtDto })
  @ApiAuthenticated(NOT_STAFF, NOT_FOUND)
  get(@Param('id', new ParseUuidPipe('Court')) id: string): Promise<CourtDto> {
    return this.courts.get(id);
  }

  @Post()
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Add a court', description: 'The court starts ACTIVE.' })
  @ApiCreatedResponse({ type: CourtDto })
  @ApiAuthenticated(
    NOT_ADMIN,
    ACTOR_DEMOTED,
    INVALID,
    {
      error: CourtErrors.codeTaken,
      summary: 'The code is used by another court',
    },
    BUSY,
  )
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() input: CreateCourtDto,
  ): Promise<CourtDto> {
    return this.courts.create(actor.id, input);
  }

  @Patch(':id')
  @Roles(Role.ADMIN)
  @ApiOperation({
    summary: 'Edit name, description or sort order',
    description: 'Send only what changes, plus expectedUpdatedAt. The code cannot be changed.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: CourtDto })
  @ApiAuthenticated(
    NOT_ADMIN,
    ACTOR_DEMOTED,
    NOT_FOUND,
    INVALID,
    {
      error: CourtErrors.changedMeanwhile,
      summary: 'Saved by someone else after expectedUpdatedAt',
      details: { updatedAt: '2027-01-05T10:05:00.000Z' },
    },
    BUSY,
  )
  update(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUuidPipe('Court')) id: string,
    @Body() input: UpdateCourtDto,
  ): Promise<CourtDto> {
    return this.courts.update(actor.id, id, input);
  }

  @Patch(':id/status')
  @Roles(Role.ADMIN)
  @ApiOperation({
    summary: 'Deactivate or activate a court',
    description:
      'INACTIVE is refused while bookings hold the court now or later (CONFIRMED, CHECKED_IN, ' +
      'PENDING_DEPOSIT whose hold has not expired); the answer lists them. Bookings and ' +
      'maintenance windows are never changed here. The current status answers 200.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: CourtDto })
  @ApiAuthenticated(
    NOT_ADMIN,
    ACTOR_DEMOTED,
    NOT_FOUND,
    INVALID,
    {
      error: CourtErrors.hasBookings,
      summary: 'Bookings hold the court now or later',
      details: {
        total: 1,
        bookings: [
          {
            id: '6b3a2f1e-9d4c-4e8b-a1f2-3c4d5e6f7a8b',
            code: 'CH7K2M9P4Q',
            courtName: 'Sân 1',
            startAt: '2027-01-10T11:00:00.000Z',
            endAt: '2027-01-10T12:30:00.000Z',
            status: 'CONFIRMED',
          },
        ],
      },
    },
    BUSY,
  )
  changeStatus(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUuidPipe('Court')) id: string,
    @Body() input: ChangeCourtStatusDto,
  ): Promise<CourtDto> {
    return this.courts.changeStatus(actor.id, id, input.status);
  }
}
