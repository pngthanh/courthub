import type { Metadata } from 'next';
import { CustomerPage } from '@/components/layout/customer-page';
import { BookingView } from '@/features/bookings/booking-view';

export const metadata: Metadata = {
  title: 'Đặt sân',
};

/** Online booking for customers (M6): free courts, price and the hold. */
export default function BookingPage() {
  return (
    <CustomerPage loadingLabel="Đang tải trang đặt sân…">
      <BookingView />
    </CustomerPage>
  );
}
