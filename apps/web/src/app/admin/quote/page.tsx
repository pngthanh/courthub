import type { Metadata } from 'next';
import { QuoteView } from '@/features/pricing/quote-view';

export const metadata: Metadata = {
  title: 'Xem giá thuê sân',
};

/** Staff and admins quote a slot for a customer at the counter (no booking is made). */
export default function AdminQuotePage() {
  return <QuoteView />;
}
