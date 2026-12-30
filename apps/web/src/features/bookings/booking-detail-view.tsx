'use client';

import { ArrowLeft, CircleCheck, Clock, Info, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useCallback } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { DAY_TYPE_LABEL } from '@/features/pricing/prices-api';
import { errorCodeOf } from '@/lib/api/api-error';
import { getErrorMessage } from '@/lib/api/error-messages';
import { BOOKING_PATH, MY_BOOKINGS_PATH } from '@/lib/auth/roles';
import { formatDateTime } from '@/lib/format';
import { formatMoney } from '@/lib/money';
import { formatCalendarDate, weekdayLabel } from '@/lib/vietnam-time';
import { BookingStatusBadge } from './booking-status-badge';
import { BOOKING_STATUS_LABEL, type BookingDetail, type BookingHistoryEntry } from './bookings-api';
import { formatCountdown, useHoldCountdown } from './hold-countdown';
import { PriceTable } from './price-table';
import { useMyBooking } from './use-bookings';

/** Reasons written by M6 and by the sample data of later modules; anything else reads generically. */
const REASON_LABEL: Readonly<Record<string, string>> = {
  BOOKING_CREATED: 'Tạo lượt đặt',
  HOLD_EXPIRED: 'Hết thời gian giữ chỗ',
  DEPOSIT_PAID: 'Đã đặt cọc',
  CHECKED_IN: 'Nhận sân',
  CHECKED_OUT: 'Trả sân',
  AUTO_NO_SHOW: 'Không đến sân',
  CUSTOMER_REQUEST: 'Khách yêu cầu hủy',
};

/** "Tạo lượt đặt → Chờ đặt cọc (hệ thống)": what happened and the state it led to. */
export function historyText(entry: BookingHistoryEntry): string {
  const reason = REASON_LABEL[entry.reasonCode] ?? 'Cập nhật trạng thái';
  const by = entry.actorType === 'SYSTEM' ? ' (hệ thống)' : '';
  return `${reason} → ${BOOKING_STATUS_LABEL[entry.toStatus]}${by}`;
}

function HoldPanel({
  booking,
  receivedAt,
  onEnd,
}: {
  booking: BookingDetail;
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

  if (booking.status !== 'PENDING_DEPOSIT') {
    return null;
  }
  if (!booking.holdActive || booking.holdExpiresAt === null) {
    return (
      <Alert data-testid="hold-ended">
        <Clock aria-hidden="true" />
        <AlertTitle>Hết thời gian giữ chỗ</AlertTitle>
        <AlertDescription>
          <p>
            Lượt đặt chưa được đặt cọc trong thời gian giữ chỗ nên không còn giữ sân. Bạn có thể đặt
            lại nếu khung giờ còn trống.
          </p>
          <Button asChild variant="outline" size="sm">
            <Link href={BOOKING_PATH}>Đặt sân khác</Link>
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
  return (
    <Alert variant="warning" data-testid="hold-active">
      <Clock aria-hidden="true" />
      <AlertTitle>
        Sân đang được giữ cho bạn:{' '}
        <span className="tabular-nums" data-testid="hold-countdown" aria-live="off">
          {remaining > 0 ? formatCountdown(remaining) : 'đang cập nhật…'}
        </span>
      </AlertTitle>
      <AlertDescription>
        <p>
          Giữ chỗ đến {formatDateTime(booking.holdExpiresAt)}. Cần đặt cọc{' '}
          <strong className="font-semibold">{formatMoney(booking.depositDue)}</strong> trước thời
          điểm này.
        </p>
        <p>
          Thanh toán cọc trực tuyến chưa có trong phiên bản này; nếu không được đặt cọc, lượt đặt tự
          hết hạn và sân được mở lại cho người khác.
        </p>
      </AlertDescription>
    </Alert>
  );
}

function Detail({
  booking,
  receivedAt,
  onHoldEnd,
}: {
  booking: BookingDetail;
  receivedAt: number;
  onHoldEnd: () => void;
}) {
  const { pricing } = booking;
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-start">
      <div className="grid gap-4">
        <HoldPanel booking={booking} receivedAt={receivedAt} onEnd={onHoldEnd} />
        <Card>
          <CardHeader>
            <CardTitle>Thông tin lượt đặt</CardTitle>
            <CardDescription>
              {booking.court.name} ({booking.court.code})
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Ngày chơi</dt>
                <dd className="font-medium">
                  {weekdayLabel(booking.date)}, {formatCalendarDate(booking.date)}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Giờ chơi</dt>
                <dd className="font-medium tabular-nums">
                  {booking.startTime}–{booking.endTime}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Loại ngày</dt>
                <dd className="font-medium">
                  {pricing.dayType === null ? '—' : DAY_TYPE_LABEL[pricing.dayType]}
                  {pricing.holidayName !== null && ` · ${pricing.holidayName}`}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Đặt lúc</dt>
                <dd className="font-medium">{formatDateTime(booking.createdAt)}</dd>
              </div>
            </dl>
            {pricing.segments.length > 0 && (
              <PriceTable date={booking.date} segments={pricing.segments} />
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Thanh toán</CardTitle>
            <CardDescription>
              Giá đã chốt khi đặt; thay đổi bảng giá sau đó không ảnh hưởng.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-2 text-sm">
              <div className="flex justify-between gap-3 text-base font-semibold">
                <dt>Tổng tiền</dt>
                <dd className="tabular-nums" data-testid="detail-total">
                  {formatMoney(booking.totalAmount)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt>
                  Tiền cọc{pricing.depositPercent === null ? '' : ` (${pricing.depositPercent}%)`}
                </dt>
                <dd className="tabular-nums" data-testid="detail-deposit">
                  {formatMoney(booking.depositAmount)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt>Đã thanh toán</dt>
                <dd className="tabular-nums" data-testid="detail-paid">
                  {formatMoney(booking.paidAmount)}
                </dd>
              </div>
              <div className="flex justify-between gap-3 font-medium">
                <dt>Còn phải trả</dt>
                <dd className="tabular-nums" data-testid="detail-due">
                  {formatMoney(booking.amountDue)}
                </dd>
              </div>
            </dl>
            <p className="mt-4 text-sm text-muted-foreground">
              Hủy trước {formatDateTime(booking.cancelDeadlineAt)} được hoàn {booking.refundPercent}
              % số tiền đã trả.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Lịch sử</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="grid gap-3 text-sm" data-testid="booking-history">
              {booking.history.map((entry) => (
                <li
                  key={`${entry.at}-${entry.toStatus}`}
                  className="grid gap-0.5 border-l-2 border-border pl-3"
                >
                  <span className="font-medium">{historyText(entry)}</span>
                  <span className="text-muted-foreground">{formatDateTime(entry.at)}</span>
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

/** /me/bookings/[id]: one booking of the signed-in customer, with the hold countdown (M6). */
export function BookingDetailView({ id }: { id: string }) {
  const search = useSearchParams();
  const created = search.get('created') === '1';
  const query = useMyBooking(id);
  const { refetch } = query;
  const onHoldEnd = useCallback(() => {
    void refetch();
  }, [refetch]);

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link href={MY_BOOKINGS_PATH}>
            <ArrowLeft aria-hidden="true" />
            Lịch đặt của tôi
          </Link>
        </Button>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            {query.isSuccess ? (
              <>
                Lượt đặt{' '}
                <span className="tabular-nums" data-testid="booking-code">
                  {query.data.code}
                </span>
              </>
            ) : (
              'Chi tiết lượt đặt'
            )}
          </h1>
          {query.isSuccess && <BookingStatusBadge booking={query.data} />}
        </div>
      </div>

      {created && query.isSuccess && (
        <Alert variant="success" role="status" data-testid="booking-created">
          <CircleCheck aria-hidden="true" />
          <AlertTitle>Đã giữ chỗ</AlertTitle>
          <AlertDescription>
            <p>
              Mã lượt đặt của bạn là <strong>{query.data.code}</strong>. Hãy ghi lại mã này khi liên
              hệ quầy.
            </p>
          </AlertDescription>
        </Alert>
      )}

      {query.isPending ? (
        <div role="status" className="grid gap-4 lg:grid-cols-2">
          <span className="sr-only">Đang tải lượt đặt…</span>
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : query.isError ? (
        errorCodeOf(query.error) === 'NOT_FOUND' ? (
          <Alert>
            <Info aria-hidden="true" />
            <AlertTitle>Không tìm thấy lượt đặt</AlertTitle>
            <AlertDescription>
              <p>Lượt đặt này không tồn tại hoặc không thuộc tài khoản của bạn.</p>
              <Button asChild variant="outline" size="sm">
                <Link href={MY_BOOKINGS_PATH}>Về lịch đặt của tôi</Link>
              </Button>
            </AlertDescription>
          </Alert>
        ) : (
          <Alert variant="danger">
            <AlertTitle>Chưa tải được lượt đặt</AlertTitle>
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
        )
      ) : (
        <Detail booking={query.data} receivedAt={query.dataUpdatedAt} onHoldEnd={onHoldEnd} />
      )}
    </div>
  );
}
