import { Module } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { LoggingModule } from './common/logging/logging.module';
import { createValidationPipe } from './common/validation/create-validation-pipe';
import { AppConfigModule } from './config/app-config.module';
import { AdminUsersModule } from './modules/admin-users/admin-users.module';
import { AuthModule } from './modules/auth/auth.module';
import { BookingsModule } from './modules/bookings/bookings.module';
import { CourtsModule } from './modules/courts/courts.module';
import { FacilitySettingsModule } from './modules/facility-settings/facility-settings.module';
import { PricingModule } from './modules/pricing/pricing.module';
import { HealthModule } from './modules/health/health.module';
import { UsersModule } from './modules/users/users.module';
import { PrismaModule } from './prisma/prisma.module';

/**
 * Root module. Infrastructure modules come first, then the business modules of src/modules/.
 * AuthModule registers the global guards: from M3 on every route needs an access token unless
 * it is marked @Public().
 *
 * The global filter and pipe are registered as providers (not in main.ts) so that tests built
 * from AppModule behave exactly like the running application.
 */
@Module({
  imports: [
    AppConfigModule,
    LoggingModule,
    PrismaModule,
    HealthModule,
    UsersModule,
    AuthModule,
    AdminUsersModule,
    FacilitySettingsModule,
    CourtsModule,
    PricingModule,
    BookingsModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_PIPE, useFactory: createValidationPipe },
  ],
})
export class AppModule {}
