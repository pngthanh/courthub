'use client';

import { CalendarCheck, Info, Loader2, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { type ReactElement, useRef } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { DAY_TYPE_LABEL } from '@/features/pricing/prices-api';
import { MY_BOOKINGS_PATH } from '@/lib/auth/roles';
import { formatDateTime } from '@/lib/format';
import { formatMoney } from '@/lib/money';
import { formatCalendarDate, minuteLabel, weekdayLabel } from '@/lib/vietnam-time';
import type { BookingFailure } from './booking-outcome';
import type { BookingQuote } from './bookings-api';
import { PriceTable } from './price-table';
import { durationLabel } from './slot-grid';

export function QuoteSummary({ quote }: { quote: BookingQuote }) {
  return (
    <div className="grid gap-4" data-testid="booking-quote">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Badge
          variant={quote.dayType === 'HOLIDAY' ? 'warning' : 'info'}
          data-testid="booking-day-type"
        >
          {DAY_TYPE_LABEL[quote.dayType]}
        </Badge>
        {quote.holidayName !== null && (
          <span className="text-muted-foreground">{quote.holidayName}</span>
        )}
      </p>
      <PriceTable date={quote.date} segments={quote.segments} />
      <dl className="grid gap-2 text-sm">
        <div className="flex justify-between gap-3 text-base font-semibold">
          <dt>Tổng tiền</dt>
          <dd className="tabular-nums" data-testid="booking-total">
            {formatMoney(quote.totalAmount)}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>Tiền cọc ({quote.depositPercent}%)</dt>
          <dd className="tabular-nums" data-testid="booking-deposit">
            {formatMoney(quote.depositAmount)}
          </dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt>Còn lại khi đến sân</dt>
          <dd className="tabular-nums">{formatMoney(quote.remainingAmount)}</dd>
        </div>
      </dl>
      <ul className="grid list-disc gap-1 pl-5 text-sm text-muted-foreground">
        <li>
          Sau khi xác nhận, sân được giữ cho bạn{' '}
          <strong className="font-medium text-foreground" data-testid="booking-hold-minutes">
            {quote.terms.holdMinutes} phút
          </strong>{' '}
          (không quá giờ bắt đầu) để đặt cọc.
        </li>
        <li>
          Hủy trước {formatDateTime(quote.terms.cancelDeadlineAt)} (giờ Việt Nam) được hoàn{' '}
          {quote.terms.refundPercent}% tiền đã trả.
        </li>
        <li>Giá trên được chốt cho lượt đặt: thay đổi bảng giá sau đó không ảnh hưởng.</li>
      </ul>
    </div>
  );
}

function failureTitle(failure: BookingFailure): string {
  switch (failure.kind) {
    case 'unknown':
      return 'Chưa rõ kết quả giữ chỗ';
    case 'price-changed':
      return 'Giá đã thay đổi';
    case 'slot-gone':
      return 'Khung giờ không còn trống';
    case 'limit':
      return 'Đã đạt số lượt giữ chỗ tối đa';
    case 'session':
      return 'Cần đăng nhập lại';
    case 'window':
    case 'refused':
      return 'Chưa giữ được chỗ';
  }
}

export interface ConfirmTarget {
  courtName: string;
  courtCode: string;
  date: string;
  start: number;
  end: number;
}

/**
 * Step 3: the quote of exactly the chosen slot, and the button that holds it. The quote is asked
 * once, when this opens (never per cell of the grid); what is confirmed is that quote's
 * fingerprint. While the request runs the dialog cannot be closed: its answer decides what happens
 * next (the booking page, a new price, or another slot), and it must not land on a choice the
 * customer already changed.
 */
export function BookingConfirmDialog({
  open,
  target,
  quote,
  quotePending,
  quoteFetching,
  quoteErrorMessage,
  onRetryQuote,
  failure,
  previousTotal,
  sending,
  unsettled,
  recovery,
  onConfirm,
  onClose,
  onCloseFocus,
}: {
  open: boolean;
  target: ConfirmTarget | undefined;
  quote: BookingQuote | undefined;
  quotePending: boolean;
  quoteFetching: boolean;
  quoteErrorMessage: string | undefined;
  onRetryQuote: () => void;
  failure: BookingFailure | undefined;
  previousTotal: number | undefined;
  sending: boolean;
  unsettled: boolean;
  recovery: ReactElement | undefined;
  onConfirm: () => void;
  onClose: () => void;
  onCloseFocus: () => void;
}) {
  const titleRef = useRef<HTMLHeadingElement>(null);
  const ready = recovery === undefined && quote !== undefined && !quoteFetching && !sending;
  const retry = failure?.kind === 'unknown' || (unsettled && failure === undefined);

  return (
    <Dialog
      open={open && target !== undefined}
      onOpenChange={(next) => {
        if (!next && !sending) {
          onClose();
        }
      }}
    >
      <DialogContent
        closeDisabled={sending}
        closeLabel="Đóng, quay lại chọn giờ"
        data-testid="booking-confirm-dialog"
        onOpenAutoFocus={(event) => {
          // The title first: a screen reader reads what this step is before any button.
          event.preventDefault();
          titleRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onCloseFocus();
        }}
        onEscapeKeyDown={(event) => {
          if (sending) {
            event.preventDefault();
          }
        }}
        onInteractOutside={(event) => {
          if (sending) {
            event.preventDefault();
          }
        }}
      >
        <DialogHeader>
          <DialogTitle ref={titleRef} tabIndex={-1} className="outline-none">
            Kiểm tra và giữ chỗ
          </DialogTitle>
          <DialogDescription>
            Kiểm tra sân, giờ và giá. Bấm “Xác nhận giữ chỗ” để giữ sân trong thời gian chờ đặt cọc.
          </DialogDescription>
        </DialogHeader>

        {target !== undefined && (
          <dl
            className="grid gap-2 rounded-md border bg-muted/40 p-3 text-sm sm:grid-cols-2"
            data-testid="confirm-target"
          >
            <div>
              <dt className="text-muted-foreground">Sân</dt>
              <dd className="font-medium">
                {target.courtName} ({target.courtCode})
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Ngày</dt>
              <dd className="font-medium">
                {weekdayLabel(target.date)}, {formatCalendarDate(target.date)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Giờ (giờ Việt Nam)</dt>
              <dd className="font-medium tabular-nums" data-testid="confirm-time">
                {minuteLabel(target.start)}–{minuteLabel(target.end)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Thời lượng</dt>
              <dd className="font-medium">{durationLabel(target.end - target.start)}</dd>
            </div>
          </dl>
        )}

        {quotePending && (
          <div role="status" className="grid gap-3">
            <span className="sr-only">Đang tính giá…</span>
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        )}
        {quoteErrorMessage !== undefined && (
          <Alert variant="danger" role="alert">
            <AlertTitle>Chưa tính được giá</AlertTitle>
            <AlertDescription>
              <p>{quoteErrorMessage}</p>
              <Button variant="outline" size="sm" onClick={onRetryQuote} disabled={quoteFetching}>
                <RefreshCw aria-hidden="true" />
                Tính lại
              </Button>
            </AlertDescription>
          </Alert>
        )}
        {quote !== undefined && <QuoteSummary quote={quote} />}

        {recovery}
        {failure !== undefined && (
          <Alert
            variant={failure.kind === 'unknown' ? 'warning' : 'danger'}
            role="alert"
            data-testid="booking-failure"
          >
            <AlertTitle>{failureTitle(failure)}</AlertTitle>
            <AlertDescription>
              <p>{failure.message}</p>
              {failure.kind === 'price-changed' &&
                previousTotal !== undefined &&
                quote !== undefined && (
                  <p>
                    Tổng tiền trước đó {formatMoney(previousTotal)}, nay{' '}
                    {formatMoney(quote.totalAmount)}. Kiểm tra lại rồi bấm xác nhận.
                  </p>
                )}
              {failure.kind === 'limit' && (
                <Link href={MY_BOOKINGS_PATH} className="font-medium underline underline-offset-4">
                  Xem lịch đặt của tôi
                </Link>
              )}
            </AlertDescription>
          </Alert>
        )}
        {unsettled && failure === undefined && !sending && (
          <Alert variant="warning" role="status" data-testid="booking-unsettled">
            <Info aria-hidden="true" />
            <AlertDescription>
              Yêu cầu giữ khung này lúc trước chưa nhận được kết quả. Bấm “Thử lại” để kiểm tra: nếu
              sân đã được giữ cho bạn, hệ thống trả về đúng lượt đó và không tạo thêm.
            </AlertDescription>
          </Alert>
        )}

        <p className="text-xs text-muted-foreground">
          Thanh toán cọc trực tuyến chưa có trong phiên bản này. Lượt giữ chỗ không được đặt cọc sẽ
          tự hết hạn khi hết thời gian giữ.
        </p>

        {/* Stays at the bottom of the dialog while its content scrolls (small phones). */}
        <DialogFooter className="sticky -bottom-6 -mx-6 -mb-6 border-t bg-card px-6 py-4">
          <Button type="button" variant="outline" disabled={sending} onClick={onClose}>
            Quay lại chọn giờ
          </Button>
          <Button
            type="button"
            disabled={!ready}
            data-testid="booking-confirm"
            onClick={onConfirm}
            aria-describedby={quoteFetching && quote !== undefined ? 'quote-refreshing' : undefined}
          >
            {sending ? (
              <>
                <Loader2 className="animate-spin" aria-hidden="true" />
                Đang giữ chỗ…
              </>
            ) : (
              <>
                <CalendarCheck aria-hidden="true" />
                {retry ? 'Thử lại' : 'Xác nhận giữ chỗ'}
              </>
            )}
          </Button>
        </DialogFooter>
        {quoteFetching && quote !== undefined && (
          <p id="quote-refreshing" className="text-sm text-muted-foreground" role="status">
            Đang cập nhật giá…
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
