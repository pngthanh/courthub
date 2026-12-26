'use client';

import { ChevronRight, Plus, RefreshCw, Search, X } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { ListPager } from '@/components/layout/list-pager';
import { useSession } from '@/components/providers/auth-provider';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError, ClientErrorCode } from '@/lib/api/api-error';
import { getErrorMessage } from '@/lib/api/error-messages';
import { AdminPath, Role } from '@/lib/auth/roles';
import { CourtStatusBadge } from './court-badges';
import { courtListHref, readCourtListParams } from './court-list-params';
import {
  COURT_STATUS_LABEL,
  type Court,
  type CourtListParams,
  CourtStatus,
  isCourtStatus,
} from './courts-api';
import { useCourtList } from './use-courts';

const STATUSES = [CourtStatus.Active, CourtStatus.Inactive] as const;

function errorCode(error: unknown): string {
  return error instanceof ApiError ? error.code : ClientErrorCode.UnknownError;
}

function isFiltered(params: CourtListParams): boolean {
  return params.q !== undefined || params.status !== undefined;
}

/** Search box and status filter. Submitting or changing the filter goes to page 1. */
function Filters({ params }: { params: CourtListParams }) {
  const router = useRouter();
  const [q, setQ] = useState(params.q ?? '');

  const go = (next: Partial<CourtListParams>) => {
    router.push(courtListHref(AdminPath.Courts, { ...params, q, ...next, page: 1 }));
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    go({});
  };

  return (
    <form
      role="search"
      aria-label="Lọc sân"
      onSubmit={onSubmit}
      className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_auto] lg:items-end"
    >
      <div className="grid gap-2">
        <Label htmlFor="court-search">Tìm kiếm</Label>
        <Input
          id="court-search"
          type="search"
          value={q}
          maxLength={50}
          placeholder="Mã sân hoặc tên sân"
          onChange={(event) => {
            setQ(event.target.value);
          }}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="court-status-filter">Trạng thái</Label>
        <NativeSelect
          id="court-status-filter"
          value={params.status ?? ''}
          onChange={(event) => {
            const value = event.target.value;
            go({ status: isCourtStatus(value) ? value : undefined });
          }}
        >
          <option value="">Tất cả trạng thái</option>
          {STATUSES.map((status) => (
            <option key={status} value={status}>
              {COURT_STATUS_LABEL[status]}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="flex gap-2 sm:col-span-2 lg:col-span-1">
        <Button type="submit" className="flex-1 lg:flex-none">
          <Search aria-hidden="true" />
          Tìm
        </Button>
        {isFiltered(params) && (
          <Button variant="ghost" asChild>
            <Link href={AdminPath.Courts}>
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
      <span className="sr-only">Đang tải danh sách sân…</span>
      {[0, 1, 2, 3].map((row) => (
        <Skeleton key={row} className="h-14 w-full" />
      ))}
    </div>
  );
}

function courtHref(court: Court): string {
  return `${AdminPath.Courts}/${court.id}`;
}

/** From 768 px: a table. Phones get the cards below instead. */
function CourtTable({ courts }: { courts: Court[] }) {
  return (
    <div className="hidden overflow-x-auto rounded-lg border bg-card md:block">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Danh sách sân</caption>
        <thead className="border-b bg-muted/60 text-muted-foreground">
          <tr>
            <th scope="col" className="px-4 py-3 font-medium">
              Mã sân
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Tên sân
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Mô tả
            </th>
            <th scope="col" className="px-4 py-3 text-right font-medium">
              Thứ tự
            </th>
            <th scope="col" className="px-4 py-3 font-medium">
              Trạng thái
            </th>
          </tr>
        </thead>
        <tbody>
          {courts.map((court) => (
            <tr key={court.id} className="border-b last:border-b-0" data-court-code={court.code}>
              <td className="px-4 py-3 font-mono font-semibold">{court.code}</td>
              <td className="px-4 py-3">
                <Link
                  href={courtHref(court)}
                  className="font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {court.name}
                </Link>
              </td>
              <td className="max-w-72 truncate px-4 py-3 text-muted-foreground">
                {court.description ?? '—'}
              </td>
              <td className="px-4 py-3 text-right tabular-nums">{court.sortOrder}</td>
              <td className="px-4 py-3">
                <CourtStatusBadge status={court.status} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CourtCards({ courts }: { courts: Court[] }) {
  return (
    <ul className="grid gap-3 md:hidden" aria-label="Danh sách sân">
      {courts.map((court) => (
        <li key={court.id} data-court-code={court.code}>
          <Link
            href={courtHref(court)}
            className="block rounded-lg border bg-card p-4 outline-none hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex items-start justify-between gap-3">
              <span className="min-w-0">
                <span className="block truncate font-medium text-primary">{court.name}</span>
                <span className="block font-mono text-sm text-muted-foreground">
                  {court.code} · Thứ tự {court.sortOrder}
                </span>
                {court.description !== null && (
                  <span className="mt-1 line-clamp-2 block text-sm text-muted-foreground">
                    {court.description}
                  </span>
                )}
              </span>
              <ChevronRight
                className="mt-1 size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
            </span>
            <span className="mt-3 flex">
              <CourtStatusBadge status={court.status} />
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Results({ params, canCreate }: { params: CourtListParams; canCreate: boolean }) {
  const list = useCourtList(params);

  if (list.isPending) {
    return <ListSkeleton />;
  }
  if (list.isError) {
    return (
      <Alert variant="danger">
        <AlertTitle>Chưa tải được danh sách sân</AlertTitle>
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
  const filtered = isFiltered(params);

  return (
    <div className="grid gap-4" aria-busy={list.isPlaceholderData}>
      <p className="text-sm text-muted-foreground" role="status" aria-live="polite">
        {list.isPlaceholderData
          ? 'Đang tải…'
          : `Tìm thấy ${pagination.totalItems.toLocaleString('vi-VN')} sân.`}
      </p>
      {items.length === 0 ? (
        <div className="rounded-lg border border-dashed bg-card px-4 py-10 text-center">
          <p className="font-medium">
            {pagination.totalItems > 0
              ? 'Trang này không có sân nào.'
              : filtered
                ? 'Không có sân nào khớp với bộ lọc.'
                : 'Chưa có sân nào.'}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {filtered || pagination.totalItems > 0
              ? 'Thử từ khóa khác hoặc xóa bộ lọc.'
              : canCreate
                ? 'Thêm sân đầu tiên bằng nút phía trên.'
                : 'Quản trị viên sẽ thêm sân của cơ sở.'}
          </p>
        </div>
      ) : (
        <>
          <CourtTable courts={items} />
          <CourtCards courts={items} />
        </>
      )}
      <ListPager
        page={params.page}
        totalPages={pagination.totalPages}
        hrefFor={(page) => courtListHref(AdminPath.Courts, { ...params, page })}
      />
    </div>
  );
}

/** /admin/courts: every court in display order, with search, status filter and pages. */
export function CourtListView() {
  const search = useSearchParams();
  const { user } = useSession();
  const params = readCourtListParams(new URLSearchParams(search.toString()));
  const canCreate = user?.role === Role.Admin;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Sân</h1>
          <p className="text-muted-foreground">
            {canCreate
              ? 'Các sân của cơ sở theo thứ tự hiển thị. Sân ngừng hoạt động không nhận lịch đặt mới.'
              : 'Các sân của cơ sở theo thứ tự hiển thị (chỉ xem).'}
          </p>
        </div>
        {canCreate && (
          <Button asChild>
            <Link href={AdminPath.NewCourt}>
              <Plus aria-hidden="true" />
              Thêm sân
            </Link>
          </Button>
        )}
      </div>

      <Card className="py-4">
        <CardContent className="px-4">
          {/* A new key when the address changes resets the search box to the address. */}
          <Filters key={search.toString()} params={params} />
        </CardContent>
      </Card>

      <Results params={params} canCreate={canCreate} />
    </div>
  );
}
