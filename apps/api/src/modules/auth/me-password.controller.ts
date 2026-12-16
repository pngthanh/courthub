import {
  Body,
  Controller,
  Header,
  HttpCode,
  HttpStatus,
  Patch,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import type { AuthenticatedUser } from '../../common/auth/authenticated-user';
import { CurrentUser } from '../../common/auth/current-user.decorator';
import { CommonErrors } from '../../common/errors/common-errors';
import { ApiAuthenticated } from '../../common/swagger/api-authenticated';
import { AppConfigService } from '../../config/app-config.service';
import { UserErrors } from '../users/users.errors';
import { RateLimits } from './auth.constants';
import { SessionErrors } from './auth.errors';
import { AuthService } from './auth.service';
import { clientInfoOf, SET_REFRESH_COOKIE_HEADER, setRefreshCookie } from './client-session';
import { AuthSessionDto } from './dto/auth-session.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { AuthThrottlerGuard } from './guards/auth-throttler.guard';

/**
 * PATCH /me/password (API-08). Lives in the auth module, next to the session logic it changes,
 * while the rest of /me belongs to the users module.
 */
@ApiTags('Account')
@Controller('me')
export class MePasswordController {
  private readonly secureCookies: boolean;

  constructor(
    private readonly auth: AuthService,
    config: AppConfigService,
  ) {
    this.secureCookies = config.secureCookies;
  }

  @Patch('password')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @UseGuards(AuthThrottlerGuard)
  @Throttle({ default: RateLimits.changePassword })
  @ApiOperation({
    summary: 'Change the password (API-08)',
    description:
      'Signs out every other device and invalidates older access tokens. This device gets a new ' +
      'session: use the returned access token; the cookie is replaced. A wrong current password ' +
      `returns 422. Limited to ${RateLimits.changePassword.limit} requests per minute per IP.`,
  })
  @ApiOkResponse({
    type: AuthSessionDto,
    description: 'Password changed; new session for this device',
    headers: SET_REFRESH_COOKIE_HEADER,
  })
  @ApiAuthenticated(
    {
      error: CommonErrors.validationFailed,
      summary: 'New password too weak, or equal to the current one',
      details: [{ field: 'newPassword', messages: ['password must contain a digit'] }],
    },
    { error: UserErrors.concurrentPasswordChange, summary: 'Changed by another request meanwhile' },
    { error: SessionErrors.currentPasswordIncorrect, summary: 'The current password is wrong' },
    { error: CommonErrors.rateLimited, summary: 'Too many requests from this IP; see Retry-After' },
    { error: CommonErrors.serviceBusy, summary: 'Database rows stayed locked too long; try again' },
  )
  async changePassword(
    @CurrentUser() user: AuthenticatedUser,
    @Body() input: ChangePasswordDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthSessionDto> {
    const session = await this.auth.changePassword(user.id, input, clientInfoOf(request));
    setRefreshCookie(response, session.refreshToken, this.secureCookies);
    return session.body;
  }
}
