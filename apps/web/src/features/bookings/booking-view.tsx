'use client';

import { useQueryClient } from '@tanstack/react-query';
import { CalendarCheck, ChevronLeft, ChevronRight, Info, Loader2, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useSession } from '@/components/providers/auth-provider';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { DAY_TYPE_LABEL } from '@/features/pricing/prices-api';
import type { BookingHours } from '@/features/pricing/quote-api';
import { useBookingHours } from '@/features/pricing/use-booking-hours';
import { errorCodeOf } from '@/lib/api/api-error';
import { getErrorMessage } from '@/lib/api/error-messages';
import { MY_BOOKINGS_PATH } from '@/lib/auth/roles';
import { formatDateTime } from '@/lib/format';
import { formatMoney } from '@/lib/money';
import { formatCalendarDate, isCalendarDate, minuteLabel, weekdayLabel } from '@/lib/vietnam-time';
import {
  type BookingChoice,
  bookingChoiceHref,
  choiceOf,
  effectiveChoice,
  endOptions,
  freeTimeLabel,
  isFree,
  quoteRequestOf,
  readBookingChoice,
  startOptions,
} from './booking-choice';
import {
  forgetIntent,
  intentOf,
  keyForIntent,
  markIntentSent,
  unsettledBooking,
} from './booking-intent';
import { type BookingFailure, bookingFailureOf } from './booking-outcome';
import {
  type Availability,
  type BookingQuote,
  createBooking,
  type NewBooking,
} from './bookings-api';
import { PriceTable } from './price-table';
import {
  availabilityQueryKey,
  BOOKINGS_QUERY_KEY,
  quoteQueryKey,
  useAvailability,
  useBookingQuote,
} from './use-bookings';

/** A POST /bookings without an answer by then is treated as "outcome unknown" (retry, same key). */
export const CREATE_BOOKING_TIMEOUT_MS = 20_000;

function durationLabel(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) {
    return `${rest} phút`;
  }
  return rest === 0 ? `${hours} giờ` : `${hours} giờ ${rest} phút`;
}

function CourtPicker({
  availability,
  choice,
  page,
  onPage,
  onPick,
}: {
  availability: Availability;
  choice: BookingChoice;
  page: number;
  onPage: (page: number) => void;
  onPick: (courtId: string) => void;
}) {
  const start = choice.start === '' ? undefined : Number(choice.start);
  const end = choice.end === '' ? undefined : Number(choice.end);
  const timesChosen = start !== undefined && end !== undefined;
  const { totalPages } = availability.pagination;

  if (availability.courts.length === 0) {
    return (
      <p
        className="rounded-md border border-dashed p-4 text-sm text-muted-foreground"
        role="status"
      >
        Hiện chưa có sân nào nhận đặt. Vui lòng quay lại sau.
      </p>
    );
  }

  return (
    <fieldset className="grid gap-2" data-testid="court-picker">
      <legend className="mb-2 text-sm font-medium">Chọn sân</legend>
      {!timesChosen && (
        <p className="text-sm text-muted-foreground">
          Chọn giờ bắt đầu và kết thúc để xem sân nào còn trống trong khung giờ đó.
        </p>
      )}
      <ul className="grid gap-2 sm:grid-cols-2">
        {availability.courts.map((court) => {
          const free = timesChosen && isFree(court.freeRanges, start, end);
          const id = `court-${court.id}`;
          return (
            <li key={court.id}>
              <label
                htmlFor={id}
                data-court-option={court.code}
                data-free={free ? 'true' : 'false'}
                className={
                  free
                    ? 'flex min-h-16 cursor-pointer items-start gap-3 rounded-md border border-input bg-card p-3 has-checked:border-primary has-checked:bg-accent has-focus-visible:ring-2 has-focus-visible:ring-ring'
                    : 'flex min-h-16 items-start gap-3 rounded-md border bg-muted/50 p-3 text-muted-foreground'
                }
              >
                <input
                  id={id}
                  type="radio"
                  name="court"
                  value={court.id}
                  className="mt-1 size-4 accent-primary"
                  checked={choice.court === court.id}
                  disabled={!free}
                  onChange={() => {
                    onPick(court.id);
                  }}
                />
                <span className="grid gap-0.5 text-sm">
                  <span className="font-medium text-foreground">
                    {court.name}{' '}
                    <span className="font-normal text-muted-foreground">({court.code})</span>
                  </span>
                  {timesChosen && (
                    <span className={free ? 'font-medium text-success-subtle-foreground' : ''}>
                      {free ? 'Còn trống khung giờ này' : 'Không trống khung giờ này'}
                    </span>
                  )}
                  <span className="text-xs">Giờ trống: {freeTimeLabel(court)}</span>
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {totalPages > 1 && (
        <nav aria-label="Trang danh sách sân" className="flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page <= 1}
            onClick={() => {
              onPage(page - 1);
            }}
          >
            <ChevronLeft aria-hidden="true" />
            Trang trước
          </Button>
          <p className="text-sm text-muted-foreground">
            Trang {page} / {totalPages}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => {
              onPage(page + 1);
            }}
          >
            Trang sau
            <ChevronRight aria-hidden="true" />
          </Button>
        </nav>
      )}
    </fieldset>
  );
}

function QuoteSummary({ quote }: { quote: BookingQuote }) {
  return (
    <div className="grid gap-4" data-testid="booking-quote">
      <p className="flex flex-wrap items-center gap-2 text-sm">
        <Badge
          variant={quote.dayType === 'HOLIDAY' ? 'warning' : 'info'}
          data-testid="booking-day-type"
        >
          {DAY_TYPE_LABEL[quote.dayType]}
        </Badge>
        <span className="text-muted-foreground">
          {weekdayLabel(quote.date)}, {formatCalendarDate(quote.date)} ·{' '}
          {durationLabel(quote.durationMinutes)}
          {quote.holidayName !== null && ` · ${quote.holidayName}`}
        </span>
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
          Hủy trước {formatDateTime(quote.terms.cancelDeadlineAt)} được hoàn{' '}
          {quote.terms.refundPercent}% tiền đã trả.
        </li>
      </ul>
    </div>
  );
}

function failureTitle(failure: BookingFailure): string {
  switch (failure.kind) {
    case 'unknown':
      return 'Chưa rõ kết quả đặt sân';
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
      return 'Chưa đặt được sân';
  }
}

/**
 * An unanswered request that differs from the current confirmation. The slot may be taken by
 * that very request, or its price may have changed. Resending the original request returns the
 * booking if there is one.
 */
function UnansweredRequest({
  request,
  sending,
  onRetry,
}: {
  request: NewBooking;
  sending: boolean;
  onRetry: () => void;
}) {
  return (
    <Alert variant="warning" role="status" data-testid="booking-unanswered">
      <AlertTitle>Chưa rõ kết quả đặt sân</AlertTitle>
      <AlertDescription>
        <p>
          Yêu cầu đặt {request.startTime}–{request.endTime}, {formatCalendarDate(request.date)} chưa
          nhận được kết quả, nên khung giờ này có thể đã được giữ cho bạn. Bấm “Kiểm tra kết quả”:
          hệ thống gửi lại đúng yêu cầu đó và không tạo thêm lượt đặt.
        </p>
        <Button type="button" variant="outline" size="sm" disabled={sending} onClick={onRetry}>
          <RefreshCw className={sending ? 'animate-spin' : undefined} aria-hidden="true" />
          {sending ? 'Đang kiểm tra…' : 'Kiểm tra kết quả'}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

function BookingForm({ hours, userId }: { hours: BookingHours; userId: string }) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [choice, setChoice] = useState<BookingChoice>(() =>
    readBookingChoice(searchParams, hours.today),
  );
  const [page, setPage] = useState(1);
  const [failure, setFailure] = useState<BookingFailure>();
  const [previousTotal, setPreviousTotal] = useState<number>();
  const [sending, setSending] = useState(false);
  // A second click while the first request runs does nothing (the button is disabled too).
  const inFlight = useRef(false);

  const date = isCalendarDate(choice.date) ? choice.date : undefined;
  const availabilityQuery = useAvailability(date, page);
  const availability = availabilityQuery.isSuccess ? availabilityQuery.data : undefined;
  const current = effectiveChoice(choice, availability);
  const request = quoteRequestOf(current);
  const quoteQuery = useBookingQuote(request);
  // Only a successful answer for exactly this slot is shown: after a failed refresh TanStack Query
  // keeps the old data next to the error, which must never be offered for confirmation.
  const quote = quoteQuery.isSuccess ? quoteQuery.data : undefined;

  // The address follows the choice, so a reload shows it again (and finds its stored key).
  const href = bookingChoiceHref(availability === undefined ? choice : current);
  useEffect(() => {
    window.history.replaceState(window.history.state, '', href);
  }, [href]);

  const booking: NewBooking | undefined =
    request !== undefined && quote !== undefined && current.court !== ''
      ? { ...request, courtId: current.court, expectedFingerprint: quote.fingerprint }
      : undefined;
  const earlier = unsettledBooking(userId);
  const unsettled =
    earlier !== undefined && booking !== undefined && intentOf(earlier) === intentOf(booking);
  const unanswered = unsettled ? undefined : earlier;
  // The tab stores one key per account. Settle the previous request before taking a new key.
  const ready =
    booking !== undefined &&
    unanswered === undefined &&
    !quoteQuery.isFetching &&
    !availabilityQuery.isFetching;

  const change = (next: Partial<BookingChoice>) => {
    setFailure(undefined);
    setPreviousTotal(undefined);
    if (next.date !== undefined && next.date !== choice.date) {
      setPage(1);
    }
    setChoice((previous) => {
      const merged = { ...previous, ...next };
      if (next.start !== undefined && availability !== undefined && merged.start !== '') {
        // Keep the end if it still fits after the new start, otherwise propose the shortest slot.
        const begin = Number(merged.start);
        const ends = endOptions(begin, availability);
        if (!ends.includes(Number(merged.end))) {
          merged.end = ends[0] === undefined ? '' : String(ends[0]);
        }
      }
      return merged;
    });
  };

  /** Sends a booking request and acts on the answer: the booking's page, or what to do instead. */
  const send = async (wanted: NewBooking) => {
    if (inFlight.current) {
      return;
    }
    const intent = intentOf(wanted);
    inFlight.current = true;
    setSending(true);
    setFailure(undefined);
    const key = keyForIntent(userId, intent);
    markIntentSent(userId, intent, true);
    try {
      const created = await createBooking(
        wanted,
        key,
        AbortSignal.timeout(CREATE_BOOKING_TIMEOUT_MS),
      );
      forgetIntent(userId);
      void queryClient.invalidateQueries({ queryKey: BOOKINGS_QUERY_KEY });
      router.push(`${MY_BOOKINGS_PATH}/${created.id}?created=1`);
    } catch (error) {
      const result = bookingFailureOf(error);
      if (result.kind !== 'unknown') {
        // A final refusal: the server kept nothing, not even the key.
        markIntentSent(userId, intent, false);
      }
      if (result.kind === 'price-changed') {
        forgetIntent(userId);
        setPreviousTotal(
          quote?.fingerprint === wanted.expectedFingerprint ? quote.totalAmount : undefined,
        );
        if (result.quote !== undefined) {
          // Show the new price for this slot; confirming it is a new decision with a new key.
          queryClient.setQueryData(quoteQueryKey(wanted), result.quote);
        } else {
          void queryClient.invalidateQueries({ queryKey: quoteQueryKey(wanted) });
        }
      }
      if (result.kind === 'slot-gone' || result.kind === 'window') {
        setChoice((previous) => ({ ...previous, court: '' }));
        void queryClient.invalidateQueries({ queryKey: availabilityQueryKey(wanted.date, page) });
      }
      setFailure(result);
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  /** Its slot becomes the choice again, so a refusal is about what the page shows. */
  const retryUnanswered = (wanted: NewBooking) => {
    setChoice(choiceOf(wanted));
    void send(wanted);
  };

  const starts = availability === undefined ? [] : startOptions(choice.date, availability);
  const ends =
    availability === undefined || current.start === ''
      ? []
      : endOptions(Number(current.start), availability);
  const latestDate = availability?.latestDate;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:items-start">
      <Card>
        <CardHeader>
          <CardTitle>Chọn ngày, giờ và sân</CardTitle>
          <CardDescription>
            Giờ Việt Nam. Mỗi lượt từ {durationLabel(hours.minDurationMinutes)} đến{' '}
            {durationLabel(hours.maxDurationMinutes)}, bắt đầu theo mốc 30 phút.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          <div className="grid gap-2">
            <Label htmlFor="booking-date">Ngày chơi</Label>
            <Input
              id="booking-date"
              type="date"
              min={hours.today}
              max={latestDate}
              value={choice.date}
              onChange={(event) => {
                change({ date: event.target.value });
              }}
            />
            <p className="text-sm text-muted-foreground">
              {date === undefined
                ? 'Chọn một ngày.'
                : `${weekdayLabel(date)}, ${formatCalendarDate(date)}.`}
              {latestDate !== undefined && ` Đặt trước được đến ${formatCalendarDate(latestDate)}.`}
            </p>
          </div>

          {availabilityQuery.isPending && date !== undefined ? (
            <div role="status" className="grid gap-3">
              <span className="sr-only">Đang tải sân trống…</span>
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-32 w-full" />
            </div>
          ) : availabilityQuery.isError ? (
            <Alert variant="danger">
              <AlertTitle>Chưa tải được sân trống</AlertTitle>
              <AlertDescription>
                <p>{getErrorMessage(errorCodeOf(availabilityQuery.error))}</p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void availabilityQuery.refetch()}
                  disabled={availabilityQuery.isFetching}
                >
                  <RefreshCw aria-hidden="true" />
                  Thử lại
                </Button>
              </AlertDescription>
            </Alert>
          ) : availability !== undefined ? (
            <>
              {starts.length === 0 ? (
                <p
                  className="rounded-md border border-dashed p-4 text-sm text-muted-foreground"
                  role="status"
                >
                  Ngày này không còn giờ nào đặt được (đã qua giờ hoặc quá gần giờ đóng cửa). Vui
                  lòng chọn ngày khác.
                </p>
              ) : (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="grid gap-2">
                    <Label htmlFor="booking-start">Giờ bắt đầu</Label>
                    <NativeSelect
                      id="booking-start"
                      value={current.start}
                      onChange={(event) => {
                        change({ start: event.target.value });
                      }}
                    >
                      <option value="">Chọn giờ</option>
                      {starts.map((minute) => (
                        <option key={minute} value={minute}>
                          {minuteLabel(minute)}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="booking-end">Giờ kết thúc</Label>
                    <NativeSelect
                      id="booking-end"
                      value={current.end}
                      disabled={current.start === ''}
                      onChange={(event) => {
                        change({ end: event.target.value });
                      }}
                    >
                      <option value="">Chọn giờ</option>
                      {ends.map((minute) => (
                        <option key={minute} value={minute}>
                          {minuteLabel(minute)}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                </div>
              )}
              <CourtPicker
                availability={availability}
                choice={current}
                page={page}
                onPage={(next) => {
                  setPage(next);
                  change({ court: '' });
                }}
                onPick={(courtId) => {
                  change({ court: courtId });
                }}
              />
            </>
          ) : null}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:sticky lg:top-6">
        <Card aria-live="polite">
          <CardHeader>
            <CardTitle>Giá và giữ chỗ</CardTitle>
            <CardDescription>
              {request === undefined
                ? 'Chọn giờ bắt đầu và kết thúc để xem giá.'
                : `${minuteLabel(Number(current.start))}–${minuteLabel(Number(current.end))}, ${formatCalendarDate(current.date)}`}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4">
            {request !== undefined && quoteQuery.isPending && (
              <div role="status" className="grid gap-3">
                <span className="sr-only">Đang tính giá…</span>
                <Skeleton className="h-24 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            )}
            {request !== undefined && quoteQuery.isError && (
              <Alert variant="danger" role="alert">
                <AlertTitle>Chưa tính được giá</AlertTitle>
                <AlertDescription>
                  <p>{getErrorMessage(errorCodeOf(quoteQuery.error))}</p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void quoteQuery.refetch()}
                    disabled={quoteQuery.isFetching}
                  >
                    <RefreshCw aria-hidden="true" />
                    Tính lại
                  </Button>
                </AlertDescription>
              </Alert>
            )}
            {quote !== undefined && <QuoteSummary quote={quote} />}

            {unanswered !== undefined && (
              <UnansweredRequest
                request={unanswered}
                sending={sending}
                onRetry={() => {
                  retryUnanswered(unanswered);
                }}
              />
            )}
            {failure !== undefined && (failure.kind !== 'unknown' || unanswered === undefined) && (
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
                        {formatMoney(quote.totalAmount)}.
                      </p>
                    )}
                  {failure.kind === 'limit' && (
                    <Link
                      href={MY_BOOKINGS_PATH}
                      className="font-medium underline underline-offset-4"
                    >
                      Xem lịch đặt của tôi
                    </Link>
                  )}
                </AlertDescription>
              </Alert>
            )}
            {unsettled && failure === undefined && !sending && (
              <Alert variant="warning" role="status">
                <Info aria-hidden="true" />
                <AlertDescription>
                  Yêu cầu đặt khung giờ này lúc trước chưa nhận được kết quả. Bấm “Thử lại” để kiểm
                  tra: nếu sân đã được giữ cho bạn, hệ thống trả về đúng lượt đặt đó và không tạo
                  thêm.
                </AlertDescription>
              </Alert>
            )}

            <Button
              type="button"
              size="lg"
              className="w-full"
              disabled={!ready || sending}
              aria-disabled={!ready || sending}
              data-testid="booking-confirm"
              onClick={() => {
                if (booking !== undefined) {
                  void send(booking);
                }
              }}
            >
              {sending ? (
                <>
                  <Loader2 className="animate-spin" aria-hidden="true" />
                  Đang giữ chỗ…
                </>
              ) : (
                <>
                  <CalendarCheck aria-hidden="true" />
                  {unsettled ? 'Thử lại' : 'Xác nhận đặt sân'}
                </>
              )}
            </Button>
            {!ready && !sending && request !== undefined && current.court === '' && (
              <p className="text-sm text-muted-foreground">Chọn một sân còn trống để xác nhận.</p>
            )}
            {quoteQuery.isFetching && quote !== undefined && (
              <p className="text-sm text-muted-foreground" role="status">
                Đang cập nhật giá…
              </p>
            )}
          </CardContent>
        </Card>

        <Alert>
          <Info aria-hidden="true" />
          <AlertTitle>Đặt cọc</AlertTitle>
          <AlertDescription>
            <p>
              Thanh toán cọc trực tuyến chưa có trong phiên bản này. Lượt giữ chỗ không được đặt cọc
              sẽ tự hết hạn khi hết thời gian giữ, và sân được mở lại cho người khác.
            </p>
          </AlertDescription>
        </Alert>
      </div>
    </div>
  );
}

/** /booking: free courts of a date, the price of the slot, and the online booking (M6). */
export function BookingView() {
  const hours = useBookingHours();
  const { user } = useSession();

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Đặt sân</h1>
        <p className="text-muted-foreground">
          Chọn ngày, khung giờ và sân còn trống. Giá được tính theo bảng giá hiện tại và giữ nguyên
          cho lượt đặt của bạn.
        </p>
      </div>
      {hours.isPending || user === null ? (
        <div role="status" className="grid gap-4">
          <span className="sr-only">Đang tải giờ mở cửa…</span>
          <Skeleton className="h-64 w-full" />
        </div>
      ) : hours.data === undefined ? (
        // Only hours never loaded: a refresh that fails keeps the choice being made.
        <Alert variant="danger">
          <AlertTitle>Chưa tải được giờ mở cửa</AlertTitle>
          <AlertDescription>
            <p>{getErrorMessage(errorCodeOf(hours.error))}</p>
            <Button
              variant="outline"
              size="sm"
              onClick={() => void hours.refetch()}
              disabled={hours.isFetching}
            >
              <RefreshCw aria-hidden="true" />
              Thử lại
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        // One form per account: switching users starts from a clean state.
        <BookingForm key={user.id} hours={hours.data} userId={user.id} />
      )}
    </div>
  );
}
