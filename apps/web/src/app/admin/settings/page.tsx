import type { Metadata } from 'next';
import { RequireAuth } from '@/components/auth/require-auth';
import { SettingsView } from '@/features/facility-settings/settings-view';
import { Role } from '@/lib/auth/roles';

export const metadata: Metadata = {
  title: 'Cấu hình cơ sở',
};

const ADMIN_ONLY = [Role.Admin] as const;

export default function SettingsPage() {
  return (
    <RequireAuth roles={ADMIN_ONLY}>
      <SettingsView />
    </RequireAuth>
  );
}
