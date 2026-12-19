'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Loader2, Lock, LockOpen, RefreshCw, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { type ReactNode, useState } from 'react';
import { useSession } from '@/components/providers/auth-provider';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormAlert } from '@/components/ui/form-alert';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, ClientErrorCode } from '@/lib/api/api-error';
import { getErrorMessage } from '@/lib/api/error-messages';
import { AdminPath, isRole, Role, ROLE_LABEL } from '@/lib/auth/roles';
import { formatDateTime } from '@/lib/format';
import { type AdminUser, changeRole, changeStatus, UserStatus } from './admin-users-api';
import { ADMIN_USERS_QUERY_KEY, userQueryKey, useUser } from './use-admin-users';
import { RoleBadge, StatusBadge } from './user-list-view';

const ROLES = [Role.Customer, Role.Staff, Role.Admin] as const;

function errorCode(error: unknown): string {
  return error instanceof ApiError ? error.code : ClientErrorCode.UnknownError;
}

/** Texts that say more than the generic message, for errors of this page. */
function actionErrorMessage(error: unknown): string {
  const code = errorCode(error);
  if (code === 'FORBIDDEN') {
    return 'Bạn không còn quyền quản trị viên. Vui lòng tải lại trang.';
  }
  if (code === 'NOT_FOUND') {
    return 'Tài khoản này không còn tồn tại.';
  }
  return getErrorMessage(code);
}

type Change = { kind: 'role'; role: Role } | { kind: 'status'; status: UserStatus };

function describe(change: Change, user: AdminUser) {
  if (change.kind === 'role') {
    return {
      title: `Đổi vai trò của ${user.fullName} thành ${ROLE_LABEL[change.role]}?`,
      description:
        'Quyền mới có hiệu lực ngay ở yêu cầu tiếp theo của người này; các phiên đăng nhập của họ được làm mới với vai trò mới. Lịch đặt và dữ liệu khác không thay đổi.',
      confirm: 'Đổi vai trò',
      pending: 'Đang đổi vai trò…',
      done: `Đã đổi vai trò thành ${ROLE_LABEL[change.role]}.`,
      destructive: false,
    };
  }
  if (change.status === UserStatus.Locked) {
    return {
      title: `Khóa tài khoản ${user.fullName}?`,
      description:
        'Tài khoản bị đăng xuất khỏi mọi thiết bị ngay lập tức và không đăng nhập được cho đến khi mở khóa. Các lịch đặt của tài khoản vẫn được giữ nguyên.',
      confirm: 'Khóa tài khoản',
      pending: 'Đang khóa…',
      done: 'Đã khóa tài khoản. Mọi phiên đăng nhập của tài khoản đã kết thúc.',
      destructive: true,
    };
  }
  return {
    title: `Mở khóa tài khoản ${user.fullName}?`,
    description:
      'Người dùng đăng nhập lại bằng mật khẩu hiện tại. Các phiên đăng nhập trước khi khóa không được khôi phục.',
    confirm: 'Mở khóa',
    pending: 'Đang mở khóa…',
    done: 'Đã mở khóa tài khoản.',
    destructive: false,
  };
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-1 py-3 sm:grid-cols-[10rem_1fr] sm:gap-4">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm font-medium break-words">{children}</dd>
    </div>
  );
}

function Actions({ user, onDone }: { user: AdminUser; onDone: (message?: string) => void }) {
  const queryClient = useQueryClient();
  const [role, setRole] = useState<Role>(user.role);
  const [pending, setPending] = useState<Change>();

  const mutation = useMutation({
    mutationFn: (change: Change) =>
      change.kind === 'role'
        ? changeRole(user.id, change.role)
        : changeStatus(user.id, change.status),
    onSuccess: async (updated, change) => {
      setPending(undefined);
      onDone(describe(change, user).done);
      queryClient.setQueryData(userQueryKey(updated.id), updated);
      await queryClient.invalidateQueries({ queryKey: [...ADMIN_USERS_QUERY_KEY, 'list'] });
    },
  });

  const open = (change: Change) => {
    mutation.reset();
    onDone(undefined);
    setPending(change);
  };

  const text = pending === undefined ? undefined : describe(pending, user);
  const locked = user.status === UserStatus.Locked;

  return (
    <div className="grid gap-6">
      <form
        className="grid gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          open({ kind: 'role', role });
        }}
      >
        <Label htmlFor="user-role">Vai trò</Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <NativeSelect
            id="user-role"
            value={role}
            onChange={(event) => {
              const value = event.target.value;
              if (isRole(value)) {
                setRole(value);
              }
            }}
            aria-describedby="user-role-hint"
          >
            {ROLES.map((option) => (
              <option key={option} value={option}>
                {ROLE_LABEL[option]}
              </option>
            ))}
          </NativeSelect>
          <Button type="submit" variant="outline" disabled={role === user.role} className="sm:w-40">
            <ShieldCheck aria-hidden="true" />
            Đổi vai trò
          </Button>
        </div>
        <p id="user-role-hint" className="text-sm text-muted-foreground">
          Nhân viên dùng khu vực quầy; quản trị viên quản lý người dùng và cấu hình.
        </p>
      </form>

      <div className="grid gap-2 border-t pt-6">
        <p className="text-sm font-medium">Trạng thái đăng nhập</p>
        <p className="text-sm text-muted-foreground">
          {locked
            ? 'Tài khoản đang bị khóa và không đăng nhập được.'
            : 'Khóa tài khoản khi nhân viên nghỉ việc hoặc tài khoản có dấu hiệu bị lạm dụng.'}
        </p>
        <div>
          {locked ? (
            <Button
              variant="outline"
              onClick={() => {
                open({ kind: 'status', status: UserStatus.Active });
              }}
            >
              <LockOpen aria-hidden="true" />
              Mở khóa tài khoản
            </Button>
          ) : (
            <Button
              variant="destructive"
              onClick={() => {
                open({ kind: 'status', status: UserStatus.Locked });
              }}
            >
              <Lock aria-hidden="true" />
              Khóa tài khoản
            </Button>
          )}
        </div>
      </div>

      <AlertDialog
        open={pending !== undefined}
        onOpenChange={(next) => {
          // The dialog stays open while the request runs, so its result is seen where it was asked.
          if (!next && !mutation.isPending) {
            setPending(undefined);
          }
        }}
      >
        {text !== undefined && pending !== undefined && (
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{text.title}</AlertDialogTitle>
              <AlertDialogDescription>{text.description}</AlertDialogDescription>
            </AlertDialogHeader>
            <FormAlert
              message={mutation.isError ? actionErrorMessage(mutation.error) : undefined}
            />
            <AlertDialogFooter>
              <AlertDialogCancel disabled={mutation.isPending}>Hủy</AlertDialogCancel>
              <Button
                variant={text.destructive ? 'destructive' : 'default'}
                disabled={mutation.isPending}
                aria-disabled={mutation.isPending}
                onClick={() => {
                  mutation.mutate(pending);
                }}
              >
                {mutation.isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
                {mutation.isPending ? text.pending : text.confirm}
              </Button>
            </AlertDialogFooter>
          </AlertDialogContent>
        )}
      </AlertDialog>
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div role="status" className="grid gap-4">
      <span className="sr-only">Đang tải thông tin tài khoản…</span>
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-48 w-full" />
    </div>
  );
}

/** /admin/users/[id]: one account, with role and lock actions (API-44, API-45). */
export function UserDetailView({ id }: { id: string }) {
  const query = useUser(id);
  const { user: me } = useSession();
  const created = useSearchParams().get('created') === '1';
  const [notice, setNotice] = useState<string>();

  const back = (
    <Button variant="ghost" size="sm" asChild className="-ml-3">
      <Link href={AdminPath.Users}>
        <ArrowLeft aria-hidden="true" />
        Danh sách người dùng
      </Link>
    </Button>
  );

  if (query.isPending) {
    return (
      <div className="space-y-6">
        {back}
        <DetailSkeleton />
      </div>
    );
  }
  if (query.isError) {
    const code = errorCode(query.error);
    return (
      <div className="space-y-6">
        {back}
        <Alert variant="danger">
          <AlertTitle>
            {code === 'NOT_FOUND' ? 'Không tìm thấy tài khoản' : 'Chưa tải được tài khoản'}
          </AlertTitle>
          <AlertDescription>
            <p>
              {code === 'NOT_FOUND'
                ? 'Tài khoản không tồn tại hoặc đường dẫn không đúng.'
                : getErrorMessage(code)}
            </p>
            {code !== 'NOT_FOUND' && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => void query.refetch()}
                disabled={query.isFetching}
              >
                <RefreshCw aria-hidden="true" />
                Thử lại
              </Button>
            )}
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  const user = query.data;
  const self = me?.id === user.id;

  return (
    <div className="space-y-6">
      {back}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-2xl font-bold tracking-tight break-words sm:text-3xl">
          {user.fullName}
        </h1>
        <RoleBadge role={user.role} />
        <StatusBadge status={user.status} />
      </div>
      <FormAlert
        message={
          notice ??
          (created
            ? 'Đã tạo tài khoản nhân viên. Hãy gửi mật khẩu ban đầu cho nhân viên và nhắc họ đổi mật khẩu sau lần đăng nhập đầu tiên.'
            : undefined)
        }
        variant="success"
      />

      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <Card>
          <CardHeader>
            <CardTitle>Thông tin tài khoản</CardTitle>
            <CardDescription>Người dùng tự cập nhật họ tên và số điện thoại.</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="divide-y">
              <DetailRow label="Email">{user.email}</DetailRow>
              <DetailRow label="Số điện thoại">{user.phone}</DetailRow>
              <DetailRow label="Ngày tạo">{formatDateTime(user.createdAt)}</DetailRow>
              <DetailRow label="Cập nhật lần cuối">{formatDateTime(user.updatedAt)}</DetailRow>
            </dl>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Phân quyền và trạng thái</CardTitle>
            <CardDescription>Mỗi thay đổi đều cần xác nhận.</CardDescription>
          </CardHeader>
          <CardContent>
            {self ? (
              <p className="text-sm text-muted-foreground">
                Đây là tài khoản của bạn. Để tránh tự khóa mình khỏi hệ thống, việc đổi vai trò hoặc
                khóa tài khoản này phải do một quản trị viên khác thực hiện.
              </p>
            ) : (
              // A new key after each save starts the controls from the saved values.
              <Actions key={`${user.role}:${user.status}`} user={user} onDone={setNotice} />
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
