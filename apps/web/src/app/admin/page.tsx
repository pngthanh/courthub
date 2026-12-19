import type { Metadata } from 'next';
import { AdminOverview } from '@/features/admin/admin-overview';

export const metadata: Metadata = {
  title: 'Quản trị',
};

export default function AdminPage() {
  return <AdminOverview />;
}
