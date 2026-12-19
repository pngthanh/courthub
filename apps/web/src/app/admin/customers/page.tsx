import type { Metadata } from 'next';
import { CustomerLookupView } from '@/features/admin-users/customer-lookup-view';

export const metadata: Metadata = {
  title: 'Tra cứu khách hàng',
};

/** Staff and admins: the admin layout already limits the area to these roles. */
export default function CustomerLookupPage() {
  return <CustomerLookupView />;
}
