'use client';

import { RefreshCw } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, ClientErrorCode } from '@/lib/api/api-error';
import { getErrorMessage } from '@/lib/api/error-messages';
import { ChangePasswordForm } from './change-password-form';
import { ProfileForm } from './profile-form';
import { useProfile } from './use-profile';

function ProfileSkeleton() {
  return (
    <div className="grid gap-4" role="status">
      <span className="sr-only">Đang tải thông tin tài khoản…</span>
      {[0, 1, 2].map((row) => (
        <div key={row} className="grid gap-2">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-10 w-full" />
        </div>
      ))}
    </div>
  );
}

function ProfileSection() {
  const profile = useProfile();

  if (profile.isPending) {
    return <ProfileSkeleton />;
  }
  if (profile.isError) {
    const code =
      profile.error instanceof ApiError ? profile.error.code : ClientErrorCode.UnknownError;
    return (
      <Alert variant="danger">
        <AlertTitle>Chưa tải được thông tin tài khoản</AlertTitle>
        <AlertDescription>
          <p>{getErrorMessage(code)}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void profile.refetch()}
            disabled={profile.isFetching}
          >
            <RefreshCw aria-hidden="true" />
            Thử lại
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
  return <ProfileForm profile={profile.data} />;
}

/** /account: profile and password of the signed-in user, for every role. */
export function AccountView() {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-4 py-8 sm:px-6 lg:py-12">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Tài khoản của tôi</h1>
        <p className="text-muted-foreground">Quản lý thông tin cá nhân và mật khẩu đăng nhập.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <Card>
          <CardHeader>
            <CardTitle>Thông tin cá nhân</CardTitle>
            <CardDescription>Tên và số điện thoại hiển thị trên lịch đặt sân.</CardDescription>
          </CardHeader>
          <CardContent>
            <ProfileSection />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Đổi mật khẩu</CardTitle>
            <CardDescription>
              Sau khi đổi, các thiết bị khác sẽ phải đăng nhập lại bằng mật khẩu mới.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ChangePasswordForm />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
