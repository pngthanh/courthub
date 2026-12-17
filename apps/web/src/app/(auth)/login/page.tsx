import type { Metadata } from 'next';
import { Suspense } from 'react';
import { AuthCard, AuthFormSkeleton } from '@/components/auth/auth-card';
import { LoginForm } from '@/features/auth/login-form';

export const metadata: Metadata = {
  title: 'Đăng nhập',
};

export default function LoginPage() {
  return (
    <AuthCard title="Đăng nhập" description="Đăng nhập để đặt sân và theo dõi lịch của bạn.">
      {/* The form reads ?next= from the URL, which is only known in the browser. */}
      <Suspense fallback={<AuthFormSkeleton fields={2} />}>
        <LoginForm />
      </Suspense>
    </AuthCard>
  );
}
