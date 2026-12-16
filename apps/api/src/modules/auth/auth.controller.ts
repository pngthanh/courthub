import {
  Body,
  Controller,
  Header,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AuthErrors } from '../../common/auth/auth-errors';
import { Public } from '../../common/auth/public.decorator';
import { AppException } from '../../common/errors/app.exception';
import { CommonErrors } from '../../common/errors/common-errors';
import { ApiErrorResponses, type ErrorExample } from '../../common/swagger/api-error-response';
import { REFRESH_TOKEN_SECURITY } from '../../common/swagger/security-schemes';
import { AppConfigService } from '../../config/app-config.service';
import { UserErrors } from '../users/users.errors';
import { REFRESH_COOKIE_NAME, RateLimits } from './auth.constants';
import { SessionErrors } from './auth.errors';
import { AuthService } from './auth.service';
import {
  clearRefreshCookie,
  clientInfoOf,
  SET_REFRESH_COOKIE_HEADER,
  setRefreshCookie,
} from './client-session';
import { AuthSessionDto } from './dto/auth-session.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { AuthThrottlerGuard } from './guards/auth-throttler.guard';
import { OriginGuard } from './guards/origin.guard';
import { readCookie } from './refresh-cookie';

/** Errors every /auth/* endpoint can return before its own logic runs. */
const ORIGIN_AND_RATE_LIMIT: ErrorExample[] = [
  { error: SessionErrors.originNotAllowed, summary: 'Origin header missing or not in APP_ORIGINS' },
  { error: CommonErrors.rateLimited, summary: 'Too many requests from this IP; see Retry-After' },
];

const BUSY: ErrorExample = {
  error: CommonErrors.serviceBusy,
  summary: 'Database rows stayed locked too long; try again',
};

/**
 * Sign-up, sign-in, refresh and sign-out (API-02..API-05). These are the only endpoints that read
 * or set the refresh cookie, so all of them are public (no access token needed), check the Origin
 * header against CSRF and are rate limited per IP.
 */
@ApiTags('Authentication')
@ApiHeader({
  name: 'Origin',
  required: true,
  description: 'Must be one of APP_ORIGINS; browsers set it automatically.',
  example: 'http://localhost:3000',
})
@Public()
@UseGuards(OriginGuard, AuthThrottlerGuard)
@Throttle({ default: RateLimits.default })
@Controller('auth')
export class AuthController {
  private readonly secureCookies: boolean;

  constructor(
    private readonly auth: AuthService,
    config: AppConfigService,
  ) {
    this.secureCookies = config.secureCookies;
  }

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: RateLimits.register })
  @ApiOperation({
    summary: 'Create a customer account and sign in (API-02)',
    description:
      'Always creates a CUSTOMER account; a `role` (or any other unknown field) is rejected with ' +
      `400. Limited to ${RateLimits.register.limit} requests per minute per IP.`,
  })
  @ApiCreatedResponse({
    type: AuthSessionDto,
    description: 'Account created and signed in',
    headers: SET_REFRESH_COOKIE_HEADER,
  })
  @ApiErrorResponses(
    {
      error: CommonErrors.validationFailed,
      summary: 'Invalid field or a field that is not allowed (e.g. role)',
      details: [{ field: 'role', messages: ['property role should not exist'] }],
    },
    {
      error: UserErrors.emailTaken,
      summary: 'Email already registered (fields lists every taken field)',
      details: { fields: ['email', 'phone'] },
    },
    {
      error: UserErrors.phoneTaken,
      summary: 'Phone number already registered',
      details: { fields: ['phone'] },
    },
    ...ORIGIN_AND_RATE_LIMIT,
    BUSY,
  )
  async register(
    @Body() input: RegisterDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthSessionDto> {
    const session = await this.auth.register(input, clientInfoOf(request));
    setRefreshCookie(response, session.refreshToken, this.secureCookies);
    return session.body;
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: RateLimits.login })
  @ApiOperation({
    summary: 'Sign in with email and password (API-03)',
    description: `Limited to ${RateLimits.login.limit} requests per minute per IP.`,
  })
  @ApiOkResponse({
    type: AuthSessionDto,
    description: 'Signed in',
    headers: SET_REFRESH_COOKIE_HEADER,
  })
  @ApiErrorResponses(
    {
      error: CommonErrors.validationFailed,
      summary: 'Email or password missing or malformed',
      details: [{ field: 'email', messages: ['email must be a valid email address'] }],
    },
    { error: SessionErrors.invalidCredentials, summary: 'Unknown email or wrong password' },
    { error: AuthErrors.accountLocked, summary: 'Right password, but the account is locked' },
    ...ORIGIN_AND_RATE_LIMIT,
    BUSY,
  )
  async login(
    @Body() input: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthSessionDto> {
    const session = await this.auth.login(input, clientInfoOf(request));
    setRefreshCookie(response, session.refreshToken, this.secureCookies);
    return session.body;
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  @ApiCookieAuth(REFRESH_TOKEN_SECURITY)
  @ApiOperation({
    summary: 'New access token from the refresh cookie (API-04)',
    description:
      'Rotates the refresh token: the cookie is replaced on every call. A token rotated more than ' +
      '20 seconds ago, or revoked, revokes the whole session. Any 401/403 from this endpoint also ' +
      'deletes the cookie.',
  })
  @ApiOkResponse({
    type: AuthSessionDto,
    description: 'New access token; the cookie holds a new refresh token',
    headers: SET_REFRESH_COOKIE_HEADER,
  })
  @ApiErrorResponses(
    { error: SessionErrors.refreshTokenMissing, summary: 'No cookie, or an unknown token' },
    { error: SessionErrors.refreshTokenExpired, summary: 'The refresh token has expired' },
    {
      error: SessionErrors.refreshTokenReused,
      summary: 'Token already rotated or revoked; the session is revoked',
    },
    { error: AuthErrors.accountLocked, summary: 'The account is locked' },
    ...ORIGIN_AND_RATE_LIMIT,
    BUSY,
  )
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthSessionDto> {
    try {
      const session = await this.auth.refresh(
        readCookie(request.headers.cookie, REFRESH_COOKIE_NAME),
        clientInfoOf(request),
      );
      setRefreshCookie(response, session.refreshToken, this.secureCookies);
      return session.body;
    } catch (error) {
      // The session is over: remove the dead cookie so the browser stops sending it. A busy
      // database (503) is temporary and keeps the cookie for the next attempt.
      if (error instanceof AppException && error.getStatus() < 500) {
        clearRefreshCookie(response, this.secureCookies);
      }
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiCookieAuth(REFRESH_TOKEN_SECURITY)
  @ApiOperation({
    summary: 'Sign this browser out (API-05)',
    description:
      'Revokes the refresh token of the cookie and deletes the cookie. Other devices stay signed ' +
      'in. Answers 204 even without a valid cookie. The access token in memory is dropped by the ' +
      'client and expires within 15 minutes.',
  })
  @ApiNoContentResponse({ description: 'Signed out; the cookie is deleted' })
  @ApiErrorResponses(...ORIGIN_AND_RATE_LIMIT, BUSY)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.auth.logout(readCookie(request.headers.cookie, REFRESH_COOKIE_NAME));
    clearRefreshCookie(response, this.secureCookies);
  }
}
