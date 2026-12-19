'use client';

import { ChevronLeft, ChevronRight, RefreshCw, Search, UserPlus, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, ClientErrorCode } from '@/lib/api/api-error';
import { getErrorMessage } from '@/lib/api/error-messages';
import { AdminPath, isRole, Role, ROLE_LABEL } from '@/lib/auth/roles';
import { formatDate } from '@/lib/format';
import {
  type AdminUser,
  isUserStatus,
  STATUS_LABEL,
  type UserListParams,
  UserStatus,
} from './admin-users-api';
import { useUserList } from './use-admin-users';
import { readUserListParams, userListHref } from './user-list-params';

const ROLES = [Role.Customer, Role.Staff, Role.Admin] as const;
const STATUSES = [UserStatus.Active, UserStatus.Locked] as const;

export function RoleBadge({ role }: { role: Role }) {
  return <Badge variant={role === Role.Customer ? 'neutral' : 'info'}>{ROLE_LABEL[role]}</Badge>;
}

export function StatusBadge({ status }: { status: UserStatus }) {
  return (
    <Badge variant={status === UserStatus.Active ? 'success' : 'danger'}>
      {STATUS_LABEL[status]}
    </Badge>
  );
}

function errorCode(error: unknown): string {
  return error instanceof ApiError ? error.code : ClientErrorCode.UnknownError;
}

/** Search box and filters. Submitting or changing a filter goes to page 1 of the new list. */
function Filters({ params }: { params: UserListParams }) {
  const router = useRouter();
  const [q, setQ] = useState(params.q ?? '');
  const filtered =
    params.q !== undefined || params.role !== undefined || params.status !== undefined;

  const go = (next: Partial<UserListParams>) => {
    router.push(userListHref(AdminPath.Users, { ...params, q, ...next, page: 1 }));
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    go({});
  };

  return (
    <form
      role="search"
      aria-label="Lọc người dùng"
      onSubmit={onSubmit}
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end"
    >
      <div className="grid gap-2 sm:col-span-2 lg:col-span-1">
        <Label htmlFor="user-search">Tìm kiếm</Label>
        <Input
          id="user-search"
          type="search"
          value={q}
          maxLength={100}
          placeholder="Email, họ tên hoặc số điện thoại"
          onChange={(event) => {
            setQ(event.target.value);
          }}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="user-role-filter">Vai trò</Label>
        <NativeSelect
          id="user-role-filter"
          value={params.role ?? ''}
          onChange={(event) => {
            const value = event.target.value;
            go({ role: isRole(value) ? value : undefined });
          }}
        >
          <option value="">Tất cả vai trò</option>
          {ROLES.map((role) => (
            <option key={role} value={role}>
              {ROLE_LABEL[role]}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="grid gap-2">
        <Label htmlFor="user-status-filter">Trạng thái</Label>
        <NativeSelect
          id="user-status-filter"
          value={params.status ?? ''}
          onChange={(event) => {
            const value = event.target.value;
            go({ status: isUserStatus(value) ? value : undefined });
          }}
        >
          <option value="">Tất cả trạng thái</option>
          {STATUSES.map((status) => (
            <option key={status} value={status}>
              {STATUS_LABEL[status]}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex gap-2 sm:col-span-2 lg:col-span-1">
        <Button type="submit" className="flex-1 lg:flex-none">
          <Search aria-hidden="true" />
          Tìm
        </Button>
        {filtered && (
          <Button variant="ghost" asChild>
            <Link href={AdminPath.Users}>
              <X aria-hidden="true" />
              Xóa bộ lọc
            </Link>
          </Button>
        )}
      </div>
    </form>
  );
}

function ListSkeleton() {
  return (
    <div role="status" className="grid gap-3">
      <span className="sr-only">Đang tải danh sách người dùng…</span>
      {[0, 1, 2, 3, 4].map((row) => (
        <Skeleton key={row} className="h-14 w-full" />
      ))}
    </div>
  );
}

/** Desktop: a table. Its columns would not fit a phone, which gets the cards below instead. */
function UserTable({ users }: { users: AdminUser[] }) {
  return (
    <div className="hidden overflow-x-auto rounded-lg border bg-card md:block">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Danh sách người dùng</caption>
        <thead className="border-b bg-muted/60 text-muted-foreground">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">
              Họ tên
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Email
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Số điện thoại
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Vai trò
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Trạng thái
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Ngày tạo
            </th>
          </tr>
        </thead>
        <tbody>
          {users.map((user) => (
            <tr key={user.id} className="border-b last:border-b-0" data-user-email={user.email}>
              <td className="px-4 py-3">
                <Link
                  href={`${AdminPath.Users}/${user.id}`}
                  className="font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {user.fullName}
                </Link>
              </td>
              <td className="max-w-64 truncate px-4 py-3">{user.email}</td>
              <td className="px-4 py-3 tabular-nums">{user.phone}</td>
              <td className="px-4 py-3">
                <RoleBadge role={user.role} />
              </td>
              <td className="px-4 py-3">
                <StatusBadge status={user.status} />
              </td>
              <td className="px-4 py-3 tabular-nums">{formatDate(user.createdAt)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function UserCards({ users }: { users: AdminUser[] }) {
  return (
    <ul className="grid gap-3 md:hidden" aria-label="Danh sách người dùng">
      {users.map((user) => (
        <li key={user.id} data-user-email={user.email}>
          <Link
            href={`${AdminPath.Users}/${user.id}`}
            className="block rounded-lg border bg-card p-4 outline-none hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex items-start justify-between gap-3">
              <span className="min-w-0">
                <span className="block truncate font-medium text-primary">{user.fullName}</span>
                <span className="block truncate text-sm text-muted-foreground">{user.email}</span>
                <span className="block text-sm text-muted-foreground tabular-nums">
                  {user.phone}
                </span>
              </span>
              <ChevronRight
                className="mt-1 size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
            </span>
            <span className="mt-3 flex flex-wrap gap-2">
              <RoleBadge role={user.role} />
              <StatusBadge status={user.status} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Pager({ params, totalPages }: { params: UserListParams; totalPages: number }) {
  const { page } = params;
  if (totalPages <= 1 && page === 1) {
    return null;
  }
  const link = (target: number) => userListHref(AdminPath.Users, { ...params, page: target });
  const previous = page > 1;
  const next = page < totalPages;

  return (
    <nav aria-label="Phân trang" className="flex items-center justify-between gap-3">
      {previous ? (
        <Button variant="outline" size="sm" asChild>
          <Link href={link(page - 1)} rel="prev">
            <ChevronLeft aria-hidden="true" />
            Trang trước
          </Link>
        </Button>
      ) : (
        <Button variant="outline" size="sm" disabled>
          <ChevronLeft aria-hidden="true" />
          Trang trước
        </Button>
      )}
      <p className="text-sm text-muted-foreground" aria-current="page">
        Trang {page} / {Math.max(totalPages, 1)}
      </p>
      {next ? (
        <Button variant="outline" size="sm" asChild>
          <Link href={link(page + 1)} rel="next">
            Trang sau
            <ChevronRight aria-hidden="true" />
          </Link>
        </Button>
      ) : (
        <Button variant="outline" size="sm" disabled>
          Trang sau
          <ChevronRight aria-hidden="true" />
        </Button>
      )}
    </nav>
  );
}

function Results({ params }: { params: UserListParams }) {
  const list = useUserList(params);

  if (list.isPending) {
    return <ListSkeleton />;
  }
  if (list.isError) {
    return (
      <Alert variant="danger">
        <AlertTitle>Chưa tải được danh sách người dùng</AlertTitle>
        <AlertDescription>
          <p>{getErrorMessage(errorCode(list.error))}</p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void list.refetch()}
            disabled={list.isFetching}
          >
            <RefreshCw aria-hidden="true" />
            Thử lại
          </Button>
        </AlertDescription>
      </Alert>
    );
  }

  const { items, pagination } = list.data;
  const filtered =
    params.q !== undefined || params.role !== undefined || params.status !== undefined;

  return (
    <div className="grid gap-4" aria-busy={list.isPlaceholderData}>
      <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
        {list.isPlaceholderData
          ? 'Đang tải…'
          : `Tìm thấy ${pagination.totalItems.toLocaleString('vi-VN')} tài khoản.`}
      </p>
      {items.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-card px-4 py-10 text-center">
          <p className="font-medium">
            {pagination.totalItems > 0
              ? 'Trang này không có tài khoản nào.'
              : filtered
                ? 'Không có tài khoản nào khớp với bộ lọc.'
                : 'Chưa có tài khoản nào.'}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {filtered || pagination.totalItems > 0
              ? 'Thử từ khóa khác hoặc xóa bộ lọc.'
              : 'Tạo tài khoản nhân viên đầu tiên bằng nút phía trên.'}
          </p>
        </div>
      ) : (
        <>
          <UserTable users={items} />
          <UserCards users={items} />
        </>
      )}
      <Pager params={params} totalPages={pagination.totalPages} />
    </div>
  );
}

/** /admin/users (UC-22, API-42): every account, with search, filters and pages. */
export function UserListView() {
  const search = useSearchParams();
  const params = readUserListParams(new URLSearchParams(search.toString()));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Người dùng</h1>
          <p className="text-muted-foreground">
            Tài khoản khách hàng, nhân viên và quản trị viên của cơ sở.
          </p>
        </div>
        <Button asChild>
          <Link href={AdminPath.NewStaff}>
            <UserPlus aria-hidden="true" />
            Tạo tài khoản nhân viên
          </Link>
        </Button>
      </div>

      <Card className="py-4">
        <CardContent className="px-4">
          {/* A new key when the address changes resets the search box to the address. */}
          <Filters key={search.toString()} params={params} />
        </CardContent>
      </Card>

      <Results params={params} />
    </div>
  );
}
