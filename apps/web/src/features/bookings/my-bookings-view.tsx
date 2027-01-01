'use client';

import { CalendarPlus, ChevronRight, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCallback } from 'react';
import { ListPager } from '@/components/layout/list-pager';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { errorCodeOf } from '@/lib/api/api-error';
import { getErrorMessage } from '@/lib/api/error-messages';
import { BOOKING_PATH, MY_BOOKINGS_PATH } from '@/lib/auth/roles';
import { formatMoney } from '@/lib/money';
import { formatCalendarDate, weekdayLabel } from '@/lib/vietnam-time';
import { BookingStatusBadge } from './booking-status-badge';
import {
  type Booking,
  BOOKING_STATUS_LABEL,
  BookingStatus,
  isBookingStatus,
  type MyBookingsParams,
} from './bookings-api';
import { formatCountdown, useHoldCountdown } from './hold-countdown';
import { useMyBookings } from './use-bookings';

const MAX_PAGE = 100_000;

/** ?page=&status= of the list; unknown values are ignored. */
export function readMyBookingsParams(search: URLSearchParams): MyBookingsParams {
  const page = Number(search.get('page'));
  const status = search.get('status');
  return {
    page: Number.isInteger(page) && page >= 1 && page <= MAX_PAGE ? page : 1,
    status: isBookingStatus(status) ? status : undefined,
  };
}

export function myBookingsHref(params: MyBookingsParams): string {
  const query = new URLSearchParams();
  if (params.status !== undefined) {
    query.set('status', params.status);
  }
  if (params.page > 1) {
    query.set('page', String(params.page));
  }
  const text = query.toString();
  return text === '' ? MY_BOOKINGS_PATH : `${MY_BOOKINGS_PATH}?${text}`;
}

function HoldLeft({
  booking,
  receivedAt,
  onEnd,
}: {
  booking: Booking;
  receivedAt: number;
  onEnd: () => void;
}) {
  const remaining = useHoldCountdown(
    {
      holdExpiresAt: booking.holdExpiresAt,
      serverTime: booking.serverTime,
      receivedAt,
      active: booking.holdActive,
    },
    onEnd,
  );
  if (!booking.holdActive) {
    return null;
  }
  return (
    <span className="text-sm tabular-nums" data-testid="list-hold-left">
      {remaining > 0
        ? `Cọc ${formatMoney(booking.depositDue)} trong ${formatCountdown(remaining)}`
        : 'Đang cập nhật…'}
    </span>
  );
}

function BookingRow({
  booking,
  receivedAt,
  onHoldEnd,
}: {
  booking: Booking;
  receivedAt: number;
  onHoldEnd: () => void;
}) {
  return (
    <li>
      <Link
        href={`${MY_BOOKINGS_PATH}/${booking.id}`}
        data-booking-code={booking.code}
        className="flex items-center gap-3 rounded-lg border bg-card p-4 shadow-sm outline-none hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="grid min-w-0 flex-1 gap-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold tabular-nums">
              <span className="sr-only">Mã </span>
              {booking.code}
            </span>
            <BookingStatusBadge booking={booking} />
          </span>
          <span className="text-sm">
            {weekdayLabel(booking.date)}, {formatCalendarDate(booking.date)} ·{' '}
            <span className="whitespace-nowrap tabular-nums">
              {booking.startTime}–{booking.endTime}
            </span>{' '}
            <span className="text-muted-foreground">(giờ Việt Nam)</span>
          </span>
          <span className="text-sm">
            {booking.court.name} ({booking.court.code})
          </span>
          <span className="flex flex-wrap gap-x-4 gap-y-1">
            <span className="text-sm tabular-nums">Tổng {formatMoney(booking.totalAmount)}</span>
            {booking.paidAmount > 0 && (
              <span className="text-sm tabular-nums">Đã trả {formatMoney(booking.paidAmount)}</span>
            )}
            <HoldLeft booking={booking} receivedAt={receivedAt} onEnd={onHoldEnd} />
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Link>
    </li>
  );
}

/** "Lượt 11–20 trên 23": where this page is in the whole list. */
export function rangeText(page: number, pageSize: number, totalItems: number): string {
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, totalItems);
  return `Lượt ${String(first)}–${String(last)} trên ${String(totalItems)}`;
}

/** /me/bookings: the customer's own bookings, newest start first (M6, M7). */
export function MyBookingsView() {
  const search = useSearchParams();
  const router = useRouter();
  const params = readMyBookingsParams(search);
  const query = useMyBookings(params);
  const { refetch } = query;
  const onHoldEnd = useCallback(() => {
    void refetch();
  }, [refetch]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Lịch đặt của tôi</h1>
          <p className="text-muted-foreground">
            Các lượt đặt sân của bạn, giờ chơi muộn nhất trước. Giờ hiển thị là giờ Việt Nam.
          </p>
        </div>
        <Button asChild>
          <Link href={BOOKING_PATH}>
            <CalendarPlus aria-hidden="true" />
            Đặt sân
          </Link>
        </Button>
      </div>

      <div className="grid max-w-xs gap-2">
        <Label htmlFor="my-bookings-status">Trạng thái</Label>
        <NativeSelect
          id="my-bookings-status"
          value={params.status ?? ''}
          onChange={(event) => {
            const { value } = event.target;
            router.push(
              myBookingsHref({ page: 1, status: isBookingStatus(value) ? value : undefined }),
            );
          }}
        >
          <option value="">Tất cả</option>
          {Object.values(BookingStatus).map((status) => (
            <option key={status} value={status}>
              {BOOKING_STATUS_LABEL[status]}
            </option>
          ))}
        </NativeSelect>
      </div>

      {query.isPending ? (
        <div role="status" className="grid gap-3">
          <span className="sr-only">Đang tải lịch đặt…</span>
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : query.isError ? (
        <Alert variant="danger">
          <AlertTitle>Chưa tải được lịch đặt</AlertTitle>
          <AlertDescription>
            <p>{getErrorMessage(errorCodeOf(query.error))}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void query.refetch()}
              disabled={query.isFetching}
            >
              <RefreshCw aria-hidden="true" />
              Thử lại
            </Button>
          </AlertDescription>
        </Alert>
      ) : query.data.items.length === 0 &&
        params.page > 1 &&
        query.data.pagination.totalItems > 0 ? (
        <Alert>
          <AlertTitle>Trang này không còn lượt đặt nào</AlertTitle>
          <AlertDescription>
            <Button asChild variant="outline" size="sm">
              <Link href={myBookingsHref({ ...params, page: 1 })}>Về trang đầu</Link>
            </Button>
          </AlertDescription>
        </Alert>
      ) : query.data.items.length === 0 ? (
        <Card>
          <CardContent className="grid justify-items-start gap-3 py-6">
            <p className="font-medium">
              {params.status === undefined
                ? 'Bạn chưa có lượt đặt sân nào.'
                : 'Không có lượt đặt nào ở trạng thái này.'}
            </p>
            <Button asChild variant="outline">
              <Link href={BOOKING_PATH}>Đặt sân ngay</Link>
            </Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <p
            className="text-sm text-muted-foreground"
            role="status"
            data-testid="my-bookings-range"
          >
            {rangeText(
              query.data.pagination.page,
              query.data.pagination.pageSize,
              query.data.pagination.totalItems,
            )}
            {params.status === undefined ? '' : ` · ${BOOKING_STATUS_LABEL[params.status]}`}
            {query.isFetching ? ' · đang cập nhật…' : ''}
          </p>
          <ul className="grid gap-3" aria-busy={query.isFetching} data-testid="my-bookings">
            {query.data.items.map((booking) => (
              <BookingRow
                key={booking.id}
                booking={booking}
                receivedAt={query.dataUpdatedAt}
                onHoldEnd={onHoldEnd}
              />
            ))}
          </ul>
          <ListPager
            page={params.page}
            totalPages={query.data.pagination.totalPages}
            hrefFor={(page) => myBookingsHref({ ...params, page })}
          />
        </>
      )}
    </div>
  );
}
