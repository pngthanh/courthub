import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { UsersModule } from '../users/users.module';
import { AdminUsersController } from './admin-users.controller';
import { AdminUsersService } from './admin-users.service';
import { CustomerLookupController } from './customer-lookup.controller';

/** Account administration (M4): user management for Admins, customer lookup for the counter. */
@Module({
  imports: [UsersModule, AuthModule],
  controllers: [AdminUsersController, CustomerLookupController],
  providers: [AdminUsersService],
})
export class AdminUsersModule {}
