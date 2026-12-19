import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerModule } from '@nestjs/throttler';
import { RolesGuard } from '../../common/auth/roles.guard';
import { AppConfigService } from '../../config/app-config.service';
import { UsersModule } from '../users/users.module';
import { AccessTokenService } from './access-token.service';
import { AuthController } from './auth.controller';
import { RateLimits } from './auth.constants';
import { AuthService } from './auth.service';
import { AuthThrottlerGuard } from './guards/auth-throttler.guard';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { OriginGuard } from './guards/origin.guard';
import { MePasswordController } from './me-password.controller';
import { PasswordHasher } from './password-hasher';
import { RefreshTokenRepository } from './refresh-token.repository';

/**
 * Authentication and authorization (M3).
 *
 * Registers two global guards, in this order:
 * 1. JwtAuthGuard: every route needs a valid access token unless marked @Public().
 * 2. RolesGuard: routes marked @Roles(...) also need one of those roles (read from the database).
 */
@Module({
  imports: [
    UsersModule,
    JwtModule.registerAsync({
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        secret: config.jwtAccessSecret,
        signOptions: { algorithm: 'HS256' },
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
    // Only applied where AuthThrottlerGuard is used (AuthController, password change), not to
    // the whole API.
    ThrottlerModule.forRoot({ throttlers: [{ name: 'default', ...RateLimits.default }] }),
  ],
  controllers: [AuthController, MePasswordController],
  providers: [
    AuthService,
    AccessTokenService,
    PasswordHasher,
    RefreshTokenRepository,
    OriginGuard,
    AuthThrottlerGuard,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
  // User administration (M4) hashes staff passwords and revokes sessions of locked accounts.
  exports: [PasswordHasher, RefreshTokenRepository],
})
export class AuthModule {}
