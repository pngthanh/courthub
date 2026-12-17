import { Body, Controller, Get, Header, Patch } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AuthErrors } from '../../common/auth/auth-errors';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { CommonErrors } from '../../common/errors/common-errors';
import { toException } from '../../common/errors/error-definition';
import { ApiAuthenticated } from '../../common/swagger/api-authenticated';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { UserProfileDto } from './dto/user-profile.dto';
import { toUserProfileDto } from './user-profile';
import { UserErrors } from './users.errors';
import { UsersService } from './users.service';

/**
 * The signed-in user's own account (API-06, API-07). No @Public(): the global JwtAuthGuard
 * requires an access token, and every query is scoped to that user's id.
 */
@ApiTags('Account')
@Controller('me')
export class MeController {
  constructor(private readonly users: UsersService) {}

  @Get()
  // Personal data must not be stored by shared caches or the browser's back/forward cache.
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'Profile and role of the signed-in user (API-06)' })
  @ApiOkResponse({ type: UserProfileDto })
  @ApiAuthenticated()
  getProfile(@CurrentUser() user: AuthenticatedUser): UserProfileDto {
    // JwtAuthGuard has just read this user from the database for this request.
    return toUserProfileDto(user);
  }

  @Patch()
  @Header('Cache-Control', 'no-store')
  @ApiOperation({
    summary: 'Change full name and/or phone number (API-07)',
    description: 'Email, role and status cannot be changed here; sending them returns 400.',
  })
  @ApiOkResponse({ type: UserProfileDto })
  @ApiAuthenticated(
    {
      error: CommonErrors.validationFailed,
      summary: 'Invalid field, or a field that cannot be changed here',
      details: [{ field: 'role', messages: ['property role should not exist'] }],
    },
    {
      error: UserErrors.phoneTaken,
      summary: 'Another account uses this phone number',
      details: { fields: ['phone'] },
    },
  )
  async updateProfile(
    @CurrentUser() user: AuthenticatedUser,
    @Body() changes: UpdateProfileDto,
  ): Promise<UserProfileDto> {
    const updated = await this.users.updateProfile(user.id, changes);
    if (updated === null) {
      // Deleted between the guard's check and this request: same answer as the guard's.
      throw toException(AuthErrors.accountNotFound);
    }
    return toUserProfileDto(updated);
  }
}
