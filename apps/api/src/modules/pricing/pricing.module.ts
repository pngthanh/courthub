import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module';
import { HolidaysController } from './holidays.controller';
import { HolidaysService } from './holidays.service';
import { PriceTableController } from './price-table.controller';
import { PriceTableService } from './price-table.service';
import { PricingController } from './pricing.controller';
import { QuoteService } from './quote.service';

/** Price list, holidays and price quotes (M5). QuoteService is reused by bookings (M6). */
@Module({
  imports: [UsersModule],
  controllers: [PriceTableController, HolidaysController, PricingController],
  providers: [PriceTableService, HolidaysService, QuoteService],
  exports: [QuoteService],
})
export class PricingModule {}
