'use client';

import { ArrowLeft, CalendarPlus, CircleCheck, Clock, Info, RefreshCw } from 'lucide-react';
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
import { formatDateTime, formatTime } from '@/lib/format';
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

/** Milestones a screen reader hears once each (not a number that changes every second), smallest first. */
const ANNOUNCE_AT_MS = [60_000, 5 * 60_000];

/** What to announce for the time left, or undefined when nothing new is worth saying. */
export function holdAnnouncement(remainingMs: number): string | undefined {
  if (remainingMs <= 0) {
    return 'Đã hết thời gian giữ chỗ. Đang kiểm tra lại với hệ thống.';
  }
  const milestone = ANNOUNCE_AT_MS.find((limit) => remainingMs <= limit);
  return milestone === undefined
    ? undefined
    : `Còn dưới ${String(milestone / 60_000)} phút giữ chỗ.`;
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
  const expiredAt = booking.history.find((entry) => entry.toStatus === 'EXPIRED')?.at;

  if (booking.status === 'EXPIRED') {
    return (
      <Alert data-testid="hold-expired">
        <Clock aria-hidden="true" />
        <AlertTitle>Hết hạn giữ chỗ</AlertTitle>
        <AlertDescription>
          <p>
            Hệ thống đã xác nhận lượt giữ chỗ hết hạn
            {expiredAt === undefined ? '' : ` lúc ${formatDateTime(expiredAt)} (giờ Việt Nam)`} vì
            chưa được đặt cọc. Sân đã được mở lại cho người khác.
          </p>
        </AlertDescription>
      </Alert>
    );
  }
  if (booking.status !== 'PENDING_DEPOSIT') {
    return null;
  }
  if (!booking.holdActive || booking.holdExpiresAt === null) {
    return (
      <Alert data-testid="hold-ended">
        <Clock aria-hidden="true" />
        <AlertTitle>Hết giờ giữ chỗ, đang chờ hệ thống xác nhận</AlertTitle>
        <AlertDescription>
          <p>
            Thời gian giữ chỗ đã hết nên lượt đặt không còn giữ sân. Trang tự kiểm tra lại với hệ
            thống cho đến khi trạng thái chuyển thành “Hết hạn giữ chỗ”.
          </p>
        </AlertDescription>
      </Alert>
    );
  }
  return (
    <Alert variant="warning" data-testid="hold-active">
      <Clock aria-hidden="true" />
      <AlertTitle>
        Sân đang được giữ cho bạn:{' '}
        <span className="tabular-nums" data-testid="hold-countdown" aria-hidden="true">
          {remaining > 0 ? formatCountdown(remaining) : 'đang cập nhật…'}
        </span>
        <span className="sr-only">đến {formatDateTime(booking.holdExpiresAt)}</span>
      </AlertTitle>
      <AlertDescription>
        <p>
          Giữ chỗ đến{' '}
          <strong className="font-semibold">{formatDateTime(booking.holdExpiresAt)}</strong> (giờ
          Việt Nam). Cần đặt cọc{' '}
          <strong className="font-semibold">{formatMoney(booking.depositDue)}</strong> trước thời
          điểm này.
        </p>
        <p>
          Thanh toán cọc trực tuyến chưa có trong phiên bản này; nếu không được đặt cọc, lượt đặt tự
          hết hạn và sân được mở lại cho người khác.
        </p>
      </AlertDescription>
      <HoldAnnouncer remaining={remaining} />
    </Alert>
  );
}

/** Polite announcements at the milestones only, so a screen reader is not flooded every second. */
function HoldAnnouncer({ remaining }: { remaining: number }) {
  return (
    <p className="sr-only" role="status" aria-live="polite" data-testid="hold-announcement">
      {holdAnnouncement(remaining) ?? ''}
    </p>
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
                <dt className="text-muted-foreground">Giờ chơi (giờ Việt Nam)</dt>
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
  // The last answer stays on screen when a later refresh fails (the page says so); a booking that
  // is gone (404) is not shown any more.
  const shown = errorCodeOf(query.error) === 'NOT_FOUND' ? undefined : query.data;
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
            {shown !== undefined ? (
              <>
                Lượt đặt{' '}
                <span className="tabular-nums" data-testid="booking-code">
                  {shown.code}
                </span>
              </>
            ) : (
              'Chi tiết lượt đặt'
            )}
          </h1>
          {shown !== undefined && <BookingStatusBadge booking={shown} />}
        </div>
      </div>

      {/* Only while the hold is on: after it ended, "Đã giữ chỗ" would contradict the state. */}
      {created && shown !== undefined && shown.status === 'PENDING_DEPOSIT' && shown.holdActive && (
        <Alert variant="success" role="status" data-testid="booking-created">
          <CircleCheck aria-hidden="true" />
          <AlertTitle>Đã giữ chỗ</AlertTitle>
          <AlertDescription>
            <p>
              Mã lượt đặt của bạn là <strong>{shown.code}</strong>. Hãy ghi lại mã này khi liên hệ
              quầy.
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
      ) : shown === undefined ? (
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
        <>
          <section
            aria-labelledby="booking-actions-heading"
            className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-3"
            data-testid="booking-actions"
          >
            <h2 id="booking-actions-heading" className="sr-only">
              Thao tác
            </h2>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={query.isFetching}
              onClick={() => void query.refetch()}
            >
              <RefreshCw
                className={query.isFetching ? 'animate-spin' : undefined}
                aria-hidden="true"
              />
              Làm mới trạng thái
            </Button>
            <Button asChild size="sm">
              <Link href={BOOKING_PATH}>
                <CalendarPlus aria-hidden="true" />
                Đặt thêm sân
              </Link>
            </Button>
            <p className="text-sm text-muted-foreground" role="status" data-testid="booking-synced">
              {query.isFetching
                ? 'Đang cập nhật…'
                : `Cập nhật lúc ${formatTime(shown.serverTime)} (giờ máy chủ)`}
            </p>
          </section>
          {query.isError && (
            <Alert variant="warning" role="alert" data-testid="booking-refresh-failed">
              <AlertTitle>Chưa cập nhật được</AlertTitle>
              <AlertDescription>
                <p>
                  {getErrorMessage(errorCodeOf(query.error))} Thông tin dưới đây là lần cập nhật gần
                  nhất; bấm “Làm mới trạng thái” để thử lại.
                </p>
              </AlertDescription>
            </Alert>
          )}
          <Detail booking={shown} receivedAt={query.dataUpdatedAt} onHoldEnd={onHoldEnd} />
        </>
      )}
    </div>
  );
}
