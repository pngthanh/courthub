import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { FacilitySettingsController } from './facility-settings.controller';
import { FacilitySettingsService } from './facility-settings.service';

/** Facility settings (M4): opening hours and booking rules, one row. */
@Module({
  imports: [UsersModule],
  controllers: [FacilitySettingsController],
  providers: [FacilitySettingsService],
  exports: [FacilitySettingsService],
})
export class FacilitySettingsModule {}
