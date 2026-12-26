import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { CourtsController } from './courts.controller';
import { CourtsService } from './courts.service';
import { MaintenanceController } from './maintenance.controller';
import { MaintenanceService } from './maintenance.service';

/** Courts and their maintenance windows (M5). */
@Module({
  imports: [UsersModule],
  controllers: [CourtsController, MaintenanceController],
  providers: [CourtsService, MaintenanceService],
})
export class CourtsModule {}
