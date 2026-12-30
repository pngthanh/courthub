import { Module } from '@nestjs/common';
import { AvailabilityController } from './availability.controller';
import { AvailabilityService } from './availability.service';
import { BookingExpiryJob } from './booking-expiry.job';
import { BookingsController } from './bookings.controller';
import { BookingsService } from './bookings.service';
import { MeBookingsController } from './me-bookings.controller';

/** Online booking engine (M6): availability, bookings waiting for a deposit, hold expiry. */
@Module({
  controllers: [AvailabilityController, BookingsController, MeBookingsController],
  providers: [AvailabilityService, BookingsService, BookingExpiryJob],
  exports: [BookingsService, BookingExpiryJob],
})
export class BookingsModule {}
