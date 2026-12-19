import {
  Body,
  Controller,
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
import { UserErrors } from '../users/users.errors';
import { AdminUserErrors } from './admin-users.errors';
import { AdminUsersService } from './admin-users.service';
import { AdminUserDto, AdminUserPageDto } from './dto/admin-user.dto';
import { ChangeRoleDto } from './dto/change-role.dto';
import { ChangeStatusDto } from './dto/change-status.dto';
import { CreateStaffDto } from './dto/create-staff.dto';
import { ListUsersQueryDto } from './dto/list-users-query.dto';

const NOT_ADMIN = { error: CommonErrors.forbidden, summary: 'Signed in, but not an Admin' };
const NOT_FOUND = { error: AdminUserErrors.userNotFound, summary: 'No account with this id' };
const ACTOR_DEMOTED = {
  error: AdminUserErrors.actorNoLongerAdmin,
  summary: 'The Admin was demoted or locked while the request ran',
};
const BUSY = { error: CommonErrors.serviceBusy, summary: 'Rows stayed locked too long; try again' };

/**
 * User management (API-42 to API-45), for Admins only. The role check runs on the role read from
 * the database for this request, and every change re-checks it under the row lock.
 */
@ApiTags('Admin · Users')
@Roles(Role.ADMIN)
@Controller('admin/users')
export class AdminUsersController {
  constructor(private readonly adminUsers: AdminUsersService) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'List accounts with filters and paging (API-42)',
    description: 'Newest first; `q` searches email, full name and phone number.',
  })
  @ApiOkResponse({ type: AdminUserPageDto })
  @ApiAuthenticated(NOT_ADMIN, {
    error: CommonErrors.validationFailed,
    summary: 'Unknown role or status, page out of range, unknown parameter',
    details: [
      {
        field: 'role',
        messages: ['role must be one of the following values: CUSTOMER, STAFF, ADMIN'],
      },
    ],
  })
  list(@Query() query: ListUsersQueryDto): Promise<AdminUserPageDto> {
    return this.adminUsers.list(query);
  }

  @Get(':id')
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Details of one account' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: AdminUserDto })
  @ApiAuthenticated(NOT_ADMIN, NOT_FOUND)
  get(@Param('id', new ParseUuidPipe('User')) id: string): Promise<AdminUserDto> {
    return this.adminUsers.get(id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Create a staff account (API-43)',
    description: 'Always creates a STAFF account. `role` or any other unknown field answers 400.',
  })
  @ApiCreatedResponse({ type: AdminUserDto })
  @ApiAuthenticated(
    NOT_ADMIN,
    ACTOR_DEMOTED,
    {
      error: CommonErrors.validationFailed,
      summary: 'Invalid field or a field that is not allowed',
      details: [{ field: 'password', messages: ['password must contain a digit'] }],
    },
    {
      error: UserErrors.emailTaken,
      summary: 'Email already used (fields lists every taken field)',
      details: { fields: ['email', 'phone'] },
    },
    {
      error: UserErrors.phoneTaken,
      summary: 'Phone number already used',
      details: { fields: ['phone'] },
    },
    BUSY,
  )
  create(
    @CurrentUser() actor: AuthenticatedUser,
    @Body() input: CreateStaffDto,
  ): Promise<AdminUserDto> {
    return this.adminUsers.createStaff(actor.id, input);
  }

  @Patch(':id/role')
  @ApiOperation({
    summary: 'Change the role of an account (API-44)',
    description:
      'Access tokens issued before the change are refused (401 TOKEN_REVOKED); the next refresh ' +
      'carries the new role. The current role answers 200 without any change. An Admin cannot ' +
      'change their own role, and the last active Admin cannot be demoted.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: AdminUserDto })
  @ApiAuthenticated(
    NOT_ADMIN,
    ACTOR_DEMOTED,
    NOT_FOUND,
    { error: CommonErrors.validationFailed, summary: 'Unknown role' },
    { error: AdminUserErrors.selfAction, summary: 'The Admin targets their own account' },
    { error: AdminUserErrors.lastAdmin, summary: 'Would demote the last active Admin' },
    BUSY,
  )
  changeRole(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUuidPipe('User')) id: string,
    @Body() input: ChangeRoleDto,
  ): Promise<AdminUserDto> {
    return this.adminUsers.changeRole(actor.id, id, input.role);
  }

  @Patch(':id/status')
  @ApiOperation({
    summary: 'Lock or unlock an account (API-45)',
    description:
      'LOCKED takes effect on the next request: every access token is refused (403 ' +
      'ACCOUNT_LOCKED) and every refresh token is revoked. ACTIVE unlocks the account; the user ' +
      'signs in again. Bookings are not touched (BR-31). An Admin cannot lock themselves, and the ' +
      'last active Admin cannot be locked.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiOkResponse({ type: AdminUserDto })
  @ApiAuthenticated(
    NOT_ADMIN,
    ACTOR_DEMOTED,
    NOT_FOUND,
    { error: CommonErrors.validationFailed, summary: 'Unknown status' },
    { error: AdminUserErrors.selfAction, summary: 'The Admin targets their own account' },
    { error: AdminUserErrors.lastAdmin, summary: 'Would lock the last active Admin' },
    BUSY,
  )
  changeStatus(
    @CurrentUser() actor: AuthenticatedUser,
    @Param('id', new ParseUuidPipe('User')) id: string,
    @Body() input: ChangeStatusDto,
  ): Promise<AdminUserDto> {
    return this.adminUsers.changeStatus(actor.id, id, input.status);
  }
}
