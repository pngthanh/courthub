import type { Metadata } from 'next';
import { CustomerPage } from '@/components/layout/customer-page';
import { MyBookingsView } from '@/features/bookings/my-bookings-view';

export const metadata: Metadata = {
  title: 'Lịch đặt của tôi',
};

export default function MyBookingsPage() {
  return (
    <CustomerPage loadingLabel="Đang tải lịch đặt…">
      <MyBookingsView />
    </CustomerPage>
  );
}
