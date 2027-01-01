'use client';

import { useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, LayoutGrid, List, RefreshCw, Search, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useSession } from '@/components/providers/auth-provider';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import type { BookingHours } from '@/features/pricing/quote-api';
import { useBookingHours } from '@/features/pricing/use-booking-hours';
import { ApiError, errorCodeOf } from '@/lib/api/api-error';
import { getErrorMessage } from '@/lib/api/error-messages';
import { MY_BOOKINGS_PATH } from '@/lib/auth/roles';
import { useDebouncedValue } from '@/lib/use-debounced-value';
import {
  addDays,
  formatCalendarDate,
  isCalendarDate,
  minuteLabel,
  weekdayLabel,
} from '@/lib/vietnam-time';
import {
  type BookingAddress,
  bookingAddressHref,
  MAX_SEARCH_LENGTH,
  readBookingAddress,
} from './booking-address';
import type { BookingChoice } from './booking-choice';
import { BookingConfirmDialog } from './booking-confirm-dialog';
import {
  forgetIntent,
  unsettledBooking,
  intentOf,
  keyForIntent,
  markIntentSent,
} from './booking-intent';
import { type BookingFailure, bookingFailureOf } from './booking-outcome';
import {
  type Availability,
  type CourtAvailability,
  createBooking,
  type NewBooking,
} from './bookings-api';
import { CourtSlotList } from './court-slot-list';
import { DateBar } from './date-bar';
import {
  canBook,
  durationLabel,
  durationOptions,
  startMinutes,
  suggestAlternatives,
} from './slot-grid';
import { GridLegend, type GridSelection, SlotGridView } from './slot-grid-view';
import {
  availabilityDateKey,
  BOOKINGS_QUERY_KEY,
  quoteQueryKey,
  useAvailability,
  useBookingQuote,
} from './use-bookings';

/** A POST /bookings without an answer by then is treated as "outcome unknown" (retry, same key). */
export const CREATE_BOOKING_TIMEOUT_MS = 20_000;

/** How long the date must stay the same before the schedule of that date is asked for. */
export const DATE_SETTLE_MS = 250;

/** Until the first answer gives the real window, dates up to this far are accepted (setting maximum). */
const FALLBACK_ADVANCE_DAYS = 60;

type ScheduleView = 'grid' | 'list';

function errorDetails(error: unknown): unknown {
  return error instanceof ApiError ? error.details : undefined;
}

/** The window (earliestDate, latestDate) a refusal of the API names, if it names one. */
function windowOf(details: unknown): { earliestDate: string; latestDate: string } | undefined {
  if (typeof details !== 'object' || details === null) {
    return undefined;
  }
  const { earliestDate, latestDate } = details as Record<string, unknown>;
  return typeof earliestDate === 'string' &&
    typeof latestDate === 'string' &&
    isCalendarDate(earliestDate) &&
    isCalendarDate(latestDate)
    ? { earliestDate, latestDate }
    : undefined;
}

function initialView(): ScheduleView {
  // Wide screens start with the grid, phones with one court at a time; the customer can switch.
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'grid';
  }
  return window.matchMedia('(min-width: 768px)').matches ? 'grid' : 'list';
}

interface Conflict {
  message: string;
  wanted: { courtId: string; start: number; duration: number };
}

function CourtSearch({ query, onSearch }: { query: string; onSearch: (text: string) => void }) {
  // Keep keystrokes local so editing the search does not re-render the court grid.
  const [searchText, setSearchText] = useState(query);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = searchText.normalize('NFC').trim().slice(0, MAX_SEARCH_LENGTH);
    setSearchText(text);
    onSearch(text);
  };
  return (
    <form role="search" className="flex flex-wrap items-end gap-2" onSubmit={submit}>
      <div className="grid gap-1">
        <Label htmlFor="court-search">Tìm sân theo tên hoặc mã</Label>
        <Input
          id="court-search"
          className="w-56"
          maxLength={MAX_SEARCH_LENGTH}
          value={searchText}
          placeholder="Ví dụ: C03, mái che"
          onChange={(event) => {
            setSearchText(event.target.value);
          }}
        />
      </div>
      <Button type="submit" variant="outline">
        <Search aria-hidden="true" />
        Tìm
      </Button>
      {query !== '' && (
        <Button
          type="button"
          variant="ghost"
          onClick={() => {
            setSearchText('');
            onSearch('');
          }}
        >
          <X aria-hidden="true" />
          Bỏ tìm “{query}”
        </Button>
      )}
    </form>
  );
}

function PageNav({
  availability,
  page,
  onPage,
}: {
  availability: Availability;
  page: number;
  onPage: (page: number) => void;
}) {
  const { totalPages, totalItems, pageSize } = availability.pagination;
  const first = totalItems === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, totalItems);
  return (
    <nav
      aria-label="Trang danh sách sân"
      className="flex flex-wrap items-center justify-between gap-3"
    >
      <p className="text-sm text-muted-foreground" data-testid="court-range">
        Sân {first}–{last} trên {totalItems} · trang {page}/{Math.max(totalPages, 1)}
      </p>
      {totalPages > 1 && (
        <div className="flex gap-2">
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
        </div>
      )}
    </nav>
  );
}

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
  const [initial] = useState<BookingAddress>(() => readBookingAddress(searchParams, hours.today));
  const [choice, setChoice] = useState<BookingChoice>(initial.choice);
  const [page, setPage] = useState(initial.page);
  const [q, setQ] = useState(initial.q);
  const [view, setView] = useState<ScheduleView>(initialView);
  const [failure, setFailure] = useState<BookingFailure>();
  const [conflict, setConflict] = useState<Conflict>();
  const [previousTotal, setPreviousTotal] = useState<number>();
  const [sending, setSending] = useState(false);
  // Set once the booking is made: the page is about to open it, and must not rewrite the address
  // meanwhile (that would cancel the navigation). Cleared when the page shows again: Next keeps
  // visited pages alive (Activity) and re-runs their effects when the customer comes Back.
  const leaving = useRef(false);
  useEffect(() => {
    leaving.current = false;
  }, []);
  // A second click while the first request runs does nothing (the button is disabled too).
  const inFlight = useRef(false);
  // The dialog was opened by a pushState of this page: closing it goes back in history, so the
  // browser's Back button and "Quay lại chọn giờ" do the same thing.
  const openedHere = useRef(false);
  const continueRef = useRef<HTMLButtonElement>(null);
  const conflictRef = useRef<HTMLDivElement>(null);

  // The step lives in the address (see booking-address.ts): Back closes the dialog, a reload opens it.
  const confirmStep = searchParams.get('step') === 'confirm';

  const date = isCalendarDate(choice.date) ? choice.date : undefined;
  const queryDate = useDebouncedValue(date, DATE_SETTLE_MS);
  const availabilityQuery = useAvailability(queryDate, page, q);
  const answer = availabilityQuery.data;
  // Only the answer for the date on screen: while another date settles or loads, nothing of the
  // previous date is shown as if it were this one.
  const availability =
    answer !== undefined && !availabilityQuery.isPlaceholderData && answer.date === date
      ? answer
      : undefined;
  const window_ = answer ??
    windowOf(errorDetails(availabilityQuery.error)) ?? {
      earliestDate: hours.today,
      latestDate: addDays(hours.today, FALLBACK_ADVANCE_DAYS),
    };

  const court = availability?.courts.find((entry) => entry.id === choice.court);
  const start = choice.start === '' ? undefined : Number(choice.start);
  const end = choice.end === '' ? undefined : Number(choice.end);
  const selection: GridSelection | undefined =
    availability !== undefined &&
    court !== undefined &&
    start !== undefined &&
    end !== undefined &&
    canBook(court, start, end - start, availability)
      ? { courtId: court.id, start, end }
      : undefined;
  // A choice that the current schedule no longer allows (taken meanwhile, lead time passed): it is
  // kept to suggest something near it, never offered for confirmation.
  const staleChoice =
    availability !== undefined &&
    choice.court !== '' &&
    start !== undefined &&
    end !== undefined &&
    selection === undefined;

  const dialogOpen = confirmStep && selection !== undefined;
  const request =
    selection === undefined
      ? undefined
      : {
          date: choice.date,
          startTime: minuteLabel(selection.start),
          endTime: minuteLabel(selection.end),
        };
  const quoteQuery = useBookingQuote(dialogOpen ? request : undefined);
  // Only a successful answer for exactly this slot: after a failed refresh TanStack Query keeps the
  // old data next to the error, which must never be offered for confirmation.
  const quote = quoteQuery.isSuccess ? quoteQuery.data : undefined;
  const booking: NewBooking | undefined =
    request !== undefined && quote !== undefined && selection !== undefined
      ? { ...request, courtId: selection.courtId, expectedFingerprint: quote.fingerprint }
      : undefined;
  // One pending key per account. A refreshed quote for the same slot can have a new fingerprint.
  const earlier = unsettledBooking(userId);
  const unsettled =
    earlier !== undefined && booking !== undefined && intentOf(earlier) === intentOf(booking);
  const unanswered = unsettled ? undefined : earlier;

  // The address follows the page state, so a reload or the way back from the login page shows it.
  const href = bookingAddressHref({
    choice,
    page,
    q,
    confirm: confirmStep && (availability === undefined || selection !== undefined),
  });
  useEffect(() => {
    if (!leaving.current && `${window.location.pathname}${window.location.search}` !== href) {
      window.history.replaceState(null, '', href);
    }
  }, [href]);

  const clearMessages = () => {
    setFailure(undefined);
    setConflict(undefined);
    setPreviousTotal(undefined);
  };

  const changeDate = (next: string) => {
    clearMessages();
    // Same court and times on another day, if the customer had chosen some: kept when still free.
    setChoice((previous) => ({ ...previous, date: next }));
  };

  const changePage = (next: number) => {
    clearMessages();
    setPage(next);
    setChoice((previous) => ({ date: previous.date, start: '', end: '', court: '' }));
  };

  const search = (text: string) => {
    setQ(text);
    changePage(1);
  };

  const pickStart = (target: CourtAvailability, minute: number) => {
    if (availability === undefined) {
      return;
    }
    clearMessages();
    const options = durationOptions(target, minute, availability);
    const wanted = selection === undefined ? undefined : selection.end - selection.start;
    const duration = wanted !== undefined && options.includes(wanted) ? wanted : options[0];
    if (duration === undefined) {
      return;
    }
    setChoice({
      date: choice.date,
      court: target.id,
      start: String(minute),
      end: String(minute + duration),
    });
  };

  const pickDuration = (duration: number) => {
    if (selection === undefined) {
      return;
    }
    clearMessages();
    setChoice({ ...choice, end: String(selection.start + duration) });
  };

  const openConfirm = () => {
    if (selection === undefined) {
      return;
    }
    setFailure(undefined);
    setPreviousTotal(undefined);
    openedHere.current = true;
    window.history.pushState(null, '', bookingAddressHref({ choice, page, q, confirm: true }));
  };

  const closeConfirm = () => {
    if (openedHere.current) {
      openedHere.current = false;
      window.history.back();
    } else {
      window.history.replaceState(
        null,
        '',
        bookingAddressHref({ choice, page, q, confirm: false }),
      );
    }
  };

  const send = async (wanted: NewBooking, checking: boolean) => {
    if (inFlight.current || leaving.current) {
      return;
    }
    const intent = intentOf(wanted);
    const pending = unsettledBooking(userId);
    if (pending !== undefined && intentOf(pending) !== intent) {
      return;
    }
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
      leaving.current = true;
      void queryClient.invalidateQueries({ queryKey: BOOKINGS_QUERY_KEY });
      // Back from the booking page returns to ?step=confirm of a slot that is now taken (by this
      // booking): the dialog does not reopen, the schedule shows the slot as taken.
      openedHere.current = false;
      router.push(`${MY_BOOKINGS_PATH}/${created.id}?created=1`);
    } catch (error) {
      const result = bookingFailureOf(error);
      if (result.kind !== 'unknown') {
        // A final refusal: the server kept nothing, not even the key.
        markIntentSent(userId, intent, false);
      }
      // A previous request can concern a different slot. Its reply must not change this selection.
      if (checking) {
        if (result.kind !== 'unknown') {
          forgetIntent(userId);
          void queryClient.invalidateQueries({ queryKey: availabilityDateKey(wanted.date) });
          void queryClient.invalidateQueries({ queryKey: quoteQueryKey(wanted) });
          setFailure(result);
        }
        return;
      }
      if (result.kind === 'price-changed') {
        forgetIntent(userId);
        setPreviousTotal(quote?.totalAmount);
        if (result.quote !== undefined) {
          // Show the new price for this slot; confirming it is a new decision with a new key.
          queryClient.setQueryData(quoteQueryKey(wanted), result.quote);
        } else {
          void queryClient.invalidateQueries({ queryKey: quoteQueryKey(wanted) });
        }
        setFailure(result);
      } else if (result.kind === 'slot-gone' || result.kind === 'window') {
        // Back to the schedule, refreshed, with slots near this one to choose from.
        forgetIntent(userId);
        if (selection !== undefined) {
          setConflict({
            message: result.message,
            wanted: {
              courtId: selection.courtId,
              start: selection.start,
              duration: selection.end - selection.start,
            },
          });
        }
        setChoice((previous) => ({ date: previous.date, start: '', end: '', court: '' }));
        void queryClient.invalidateQueries({ queryKey: availabilityDateKey(wanted.date) });
        closeConfirm();
      } else {
        setFailure(result);
      }
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  const recovery =
    unanswered === undefined ? undefined : (
      <UnansweredRequest
        request={unanswered}
        sending={sending}
        onRetry={() => void send(unanswered, true)}
      />
    );

  // Without a valid choice the dialog cannot show: a reload with ?step=confirm on a slot that is
  // gone lands on the schedule (with suggestions).
  const scheduleHref = bookingAddressHref({ choice, page, q, confirm: false });
  const confirmImpossible = confirmStep && availability !== undefined && selection === undefined;
  useEffect(() => {
    if (confirmImpossible && !leaving.current) {
      openedHere.current = false;
      window.history.replaceState(null, '', scheduleHref);
    }
  }, [confirmImpossible, scheduleHref]);

  const wanted =
    conflict?.wanted ??
    (staleChoice && start !== undefined && end !== undefined
      ? { courtId: choice.court, start, duration: end - start }
      : undefined);
  const refreshing = availabilityQuery.isFetching;
  const alternatives =
    wanted !== undefined && availability !== undefined && !refreshing
      ? suggestAlternatives(availability, wanted)
      : [];

  const target =
    selection !== undefined && court !== undefined
      ? {
          courtName: court.name,
          courtCode: court.code,
          date: choice.date,
          start: selection.start,
          end: selection.end,
        }
      : undefined;

  return (
    <div className="grid gap-6">
      <Card>
        <CardContent className="grid gap-6">
          <DateBar
            date={choice.date}
            earliestDate={window_.earliestDate}
            latestDate={window_.latestDate}
            onChange={changeDate}
          />

          <section aria-labelledby="booking-slots-heading" className="grid gap-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <h2 id="booking-slots-heading" className="text-base font-semibold">
                2. Chọn sân và giờ bắt đầu
              </h2>
              <div className="flex rounded-md border p-0.5" role="group" aria-label="Cách xem lịch">
                <Button
                  type="button"
                  size="sm"
                  variant={view === 'grid' ? 'default' : 'ghost'}
                  aria-pressed={view === 'grid'}
                  onClick={() => {
                    setView('grid');
                  }}
                >
                  <LayoutGrid aria-hidden="true" />
                  Lưới
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={view === 'list' ? 'default' : 'ghost'}
                  aria-pressed={view === 'list'}
                  onClick={() => {
                    setView('list');
                  }}
                >
                  <List aria-hidden="true" />
                  Theo sân
                </Button>
              </div>
            </div>

            <CourtSearch query={q} onSearch={search} />

            {conflict !== undefined && (
              <div
                ref={conflictRef}
                tabIndex={-1}
                className="outline-none"
                data-testid="booking-conflict"
              >
                <Alert variant="danger" role="alert">
                  <AlertTitle>Khung giờ vừa chọn không còn trống</AlertTitle>
                  <AlertDescription>
                    <p>{conflict.message}</p>
                    <p>Lịch đã được làm mới. Chọn một khung khác bên dưới hoặc trên lịch.</p>
                  </AlertDescription>
                </Alert>
              </div>
            )}
            {conflict === undefined && staleChoice && (
              <Alert variant="warning" role="status" data-testid="booking-stale">
                <AlertTitle>Khung đã chọn không còn đặt được</AlertTitle>
                <AlertDescription>
                  <p>
                    {minuteLabel(start ?? 0)}–{minuteLabel(end ?? 0)} ngày{' '}
                    {formatCalendarDate(choice.date)} đã có người giữ, đã qua giờ đặt hoặc không còn
                    trong trang này. Chọn lại trên lịch.
                  </p>
                </AlertDescription>
              </Alert>
            )}

            {date === undefined ? (
              <p className="text-sm text-muted-foreground">Chọn một ngày để xem lịch.</p>
            ) : availability === undefined && availabilityQuery.isError ? (
              <Alert variant="danger" role="alert">
                <AlertTitle>Chưa tải được lịch sân</AlertTitle>
                <AlertDescription>
                  <p>{getErrorMessage(errorCodeOf(availabilityQuery.error))}</p>
                  {errorCodeOf(availabilityQuery.error) === 'BOOKING_DATE_OUT_OF_RANGE' ? (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        changeDate(window_.earliestDate);
                      }}
                    >
                      Về ngày {formatCalendarDate(window_.earliestDate)}
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void availabilityQuery.refetch()}
                      disabled={availabilityQuery.isFetching}
                    >
                      <RefreshCw aria-hidden="true" />
                      Thử lại
                    </Button>
                  )}
                </AlertDescription>
              </Alert>
            ) : availability === undefined ? (
              <div role="status" className="grid gap-3" data-testid="schedule-loading">
                <span className="sr-only">Đang tải lịch sân ngày {formatCalendarDate(date)}…</span>
                <Skeleton className="h-8 w-64" />
                <Skeleton className="h-56 w-full" />
              </div>
            ) : availability.courts.length === 0 && availability.pagination.totalItems > 0 ? (
              <Alert>
                <AlertTitle>Trang này không còn sân nào</AlertTitle>
                <AlertDescription>
                  <Button type="button" variant="outline" size="sm" onClick={() => changePage(1)}>
                    Về trang đầu
                  </Button>
                </AlertDescription>
              </Alert>
            ) : availability.courts.length === 0 ? (
              <p
                className="rounded-md border border-dashed p-4 text-sm text-muted-foreground"
                role="status"
              >
                {q === ''
                  ? 'Hiện chưa có sân nào nhận đặt. Vui lòng quay lại sau.'
                  : `Không tìm thấy sân nào có “${q}”. Thử từ khóa khác hoặc bỏ tìm.`}
              </p>
            ) : (
              <div className="grid gap-4" aria-busy={refreshing}>
                {availability.courts.every(
                  (entry) => startMinutes(entry, availability).length === 0,
                ) && (
                  <p
                    className="rounded-md border border-dashed p-4 text-sm text-muted-foreground"
                    role="status"
                    data-testid="schedule-full"
                  >
                    {weekdayLabel(availability.date)}, {formatCalendarDate(availability.date)}: các
                    sân trong trang này không còn giờ nào bắt đầu được. Xem trang khác, ngày khác,
                    hoặc bỏ tìm.
                  </p>
                )}
                {view === 'grid' ? (
                  <>
                    <SlotGridView
                      availability={availability}
                      selection={selection}
                      onPickStart={pickStart}
                    />
                    <GridLegend minDuration={availability.minDurationMinutes} />
                  </>
                ) : (
                  <CourtSlotList
                    availability={availability}
                    courtId={selection?.courtId ?? choice.court}
                    selection={selection}
                    onPickCourt={(courtId) => {
                      clearMessages();
                      setChoice({ date: choice.date, court: courtId, start: '', end: '' });
                    }}
                    onPickStart={pickStart}
                  />
                )}
                <PageNav availability={availability} page={page} onPage={changePage} />
              </div>
            )}

            {wanted !== undefined && availability !== undefined && (
              <section
                aria-labelledby="alternatives-heading"
                className="grid gap-2"
                data-testid="alternatives"
              >
                <h3 id="alternatives-heading" className="text-sm font-semibold">
                  Gợi ý khung còn trống gần {minuteLabel(wanted.start)} (
                  {durationLabel(wanted.duration)})
                </h3>
                <p className="text-sm text-muted-foreground">
                  Tìm trong {availability.courts.length} sân của trang {page}/
                  {Math.max(availability.pagination.totalPages, 1)}
                  {q === '' ? '' : ` (tìm “${q}”)`}, ngày {formatCalendarDate(availability.date)}.
                </p>
                {refreshing ? (
                  <p className="text-sm text-muted-foreground" role="status">
                    Đang làm mới lịch…
                  </p>
                ) : alternatives.length === 0 ? (
                  <p className="text-sm" role="status">
                    Không còn khung nào trên trang này. Xem trang khác hoặc chọn ngày khác.
                  </p>
                ) : (
                  <ul className="flex flex-wrap gap-2">
                    {alternatives.map((alternative) => (
                      <li key={`${alternative.courtId}-${String(alternative.start)}`}>
                        <Button
                          type="button"
                          variant="outline"
                          data-alternative={`${alternative.courtCode}-${String(alternative.start)}`}
                          onClick={() => {
                            clearMessages();
                            setChoice({
                              date: choice.date,
                              court: alternative.courtId,
                              start: String(alternative.start),
                              end: String(alternative.start + alternative.duration),
                            });
                          }}
                        >
                          {alternative.courtName} · {minuteLabel(alternative.start)}–
                          {minuteLabel(alternative.start + alternative.duration)}
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </section>
        </CardContent>
      </Card>

      <Card aria-labelledby="booking-summary-heading">
        <CardHeader>
          <CardTitle id="booking-summary-heading">3. Kiểm tra và giữ chỗ</CardTitle>
          <CardDescription>
            Giá được tính khi bạn bấm “Tiếp tục” và giữ nguyên cho lượt đặt của bạn.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4" aria-live="polite">
          {selection === undefined || court === undefined || availability === undefined ? (
            <p className="text-sm text-muted-foreground" data-testid="selection-empty">
              Chưa chọn khung giờ. Chọn một ô còn trống trên lịch (hoặc một giờ bắt đầu khi xem theo
              sân).
            </p>
          ) : (
            <div className="flex flex-wrap items-end gap-4">
              <p className="grow text-sm" data-testid="selection-summary">
                <span className="font-medium">
                  {court.name} ({court.code})
                </span>{' '}
                · {weekdayLabel(choice.date)}, {formatCalendarDate(choice.date)} ·{' '}
                <span className="tabular-nums">
                  {minuteLabel(selection.start)}–{minuteLabel(selection.end)}
                </span>{' '}
                (giờ Việt Nam)
              </p>
              <div className="grid gap-1">
                <Label htmlFor="booking-duration">Thời lượng</Label>
                <NativeSelect
                  id="booking-duration"
                  value={String(selection.end - selection.start)}
                  onChange={(event) => {
                    pickDuration(Number(event.target.value));
                  }}
                >
                  {durationOptions(court, selection.start, availability).map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {durationLabel(minutes)} (đến {minuteLabel(selection.start + minutes)})
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <Button
                ref={continueRef}
                type="button"
                size="lg"
                data-testid="booking-continue"
                disabled={refreshing || sending}
                onClick={openConfirm}
              >
                Tiếp tục
              </Button>
            </div>
          )}
          {!dialogOpen && recovery}
          {!dialogOpen && failure !== undefined && failure.kind !== 'unknown' && (
            <Alert variant="danger">
              <AlertTitle>
                {failure.kind === 'slot-gone' ? 'Khung giờ không còn trống' : 'Chưa giữ được chỗ'}
              </AlertTitle>
              <AlertDescription>{failure.message}</AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      <BookingConfirmDialog
        open={dialogOpen}
        target={target}
        quote={quote}
        quotePending={dialogOpen && quoteQuery.isPending}
        quoteFetching={quoteQuery.isFetching}
        quoteErrorMessage={
          quoteQuery.isError ? getErrorMessage(errorCodeOf(quoteQuery.error)) : undefined
        }
        onRetryQuote={() => void quoteQuery.refetch()}
        failure={unanswered === undefined ? failure : undefined}
        recovery={recovery}
        previousTotal={previousTotal}
        sending={sending}
        unsettled={unsettled}
        onConfirm={() => {
          if (booking !== undefined && unanswered === undefined) {
            void send(booking, false);
          }
        }}
        onClose={closeConfirm}
        onCloseFocus={() => {
          (conflictRef.current ?? continueRef.current)?.focus();
        }}
      />
    </div>
  );
}

/** /booking: the schedule of a date, the price of the chosen slot, and the online booking (M6, M7). */
export function BookingView() {
  const hours = useBookingHours();
  const { user } = useSession();

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Đặt sân</h1>
        <p className="text-muted-foreground">
          Chọn ngày, rồi một ô còn trống trên lịch. Giờ hiển thị là giờ Việt Nam; giá được tính theo
          bảng giá hiện tại và giữ nguyên cho lượt đặt của bạn.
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
