import { Module } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { LoggingModule } from './common/logging/logging.module';
import { createValidationPipe } from './common/validation/create-validation-pipe';
import { AppConfigModule } from './config/app-config.module';
import { HealthModule } from './modules/health/health.module';
import { PrismaModule } from './prisma/prisma.module';

/**
 * Root module. Infrastructure modules come first; business modules (auth, courts, bookings, ...)
 * are added under src/modules/ from M2 on.
 *
 * The global filter and pipe are registered as providers (not in main.ts) so that tests built
 * from AppModule behave exactly like the running application.
 */
@Module({
  imports: [AppConfigModule, LoggingModule, PrismaModule, HealthModule],
  providers: [
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_PIPE, useFactory: createValidationPipe },
  ],
})
export class AppModule {}
