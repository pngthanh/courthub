import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { resetSessionStore } from '@/lib/auth/session-store';
import {
  apiError,
  CUSTOMER,
  deferredReply,
  FakeApi,
  type RecordedCall,
  sessionReply,
} from '@/test-support/fake-api';
import { HOURS } from '@/test-support/m5-fixtures';
import {
  availability,
  booking,
  BOOKING_ID,
  BOOKING_QUOTE,
  COURT_A,
  COURT_B,
  FINGERPRINT_B,
  OTHER_CUSTOMER,
} from '@/test-support/m6-fixtures';
import { navigation } from '@/test-support/next-navigation';
import { refreshInBackground, renderSettled } from '@/test-support/render';
import { forgetAllIntents } from './booking-intent';
import { BookingView } from './booking-view';

// The page keeps its state in the address with history.pushState/replaceState, as Next.js allows;
// useSearchParams follows window.location here as it does in the browser.
jest.mock('next/navigation', () => ({
  ...jest.requireActual('../../test-support/next-navigation').mock,
  useSearchParams: jest.requireActual('../../test-support/location-search').useLocationSearch,
}));

const SLOT = 'date=2027-01-06&start=930&end=990';

function api(user: object = CUSTOMER): FakeApi {
  return new FakeApi()
    .on('POST /auth/refresh', sessionReply(user))
    .on('GET /pricing/hours', { status: 200, body: HOURS })
    .on('GET /availability', { status: 200, body: availability() })
    .on('POST /pricing/quote', { status: 200, body: BOOKING_QUOTE });
}

function at(search: string): void {
  window.history.replaceState(null, '', `/booking${search === '' ? '' : `?${search}`}`);
}

function params(): URLSearchParams {
  return new URLSearchParams(window.location.search);
}

/** The GET /availability requests, as their query strings. */
function scheduleRequests(fake: FakeApi): URLSearchParams[] {
  return fake.calls
    .filter((call) => call.method === 'GET' && call.path.startsWith('/availability?'))
    .map((call) => new URLSearchParams(call.path.split('?')[1]));
}

async function cell(code: string, minute: number): Promise<HTMLElement> {
  return waitFor(() => {
    const found = document.querySelector<HTMLElement>(
      `[data-grid-court="${code}"] [data-minute="${String(minute)}"]`,
    );
    if (found === null) {
      throw new Error(`no cell ${code} ${String(minute)}`);
    }
    return found;
  });
}

function confirmButton(): HTMLElement {
  return screen.getByTestId('booking-confirm');
}

async function quoteReady(): Promise<void> {
  await screen.findByTestId('booking-quote');
  await waitFor(() => {
    expect(confirmButton()).toBeEnabled();
  });
}

/** Picks the start cell, then "Tiếp tục": the dialog opens with the price of that slot. */
async function chooseAndContinue(code = 'C02', minute = 930): Promise<void> {
  fireEvent.click(await cell(code, minute));
  const next = await screen.findByTestId('booking-continue');
  await waitFor(() => {
    expect(next).toBeEnabled();
  });
  fireEvent.click(next);
  await screen.findByTestId('booking-confirm-dialog');
  await quoteReady();
}

function keyOf(call: RecordedCall | undefined): string | undefined {
  return call?.headers['Idempotency-Key'];
}

describe('BookingView', () => {
  beforeEach(() => {
    resetSessionStore();
    window.sessionStorage.clear();
    forgetAllIntents();
    navigation.reset('/booking');
    at(SLOT);
  });

  it('acceptance: grid, price on "Tiếp tục" only, then books with a key and opens the booking', async () => {
    const fake = api().on('POST /bookings', { status: 201, body: booking() });
    at('date=2027-01-06');
    await renderSettled(<BookingView />);
    // Court A is taken 15:30–16:30, court B is free; the state is in the name, not only the colour.
    expect(await cell('C01', 930)).toHaveAttribute('data-cell-state', 'busy');
    expect(await cell('C01', 930)).toHaveAccessibleName('Sân 1, 15:30–16:00, đã kín');
    expect(await cell('C02', 930)).toHaveAttribute('data-cell-state', 'start');
    expect(screen.getByTestId('selection-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('booking-continue')).not.toBeInTheDocument();

    // Trying a few cells asks the API nothing.
    fireEvent.click(await cell('C02', 600));
    fireEvent.click(await cell('C01', 930)); // taken: ignored
    fireEvent.click(await cell('C02', 930));
    expect(fake.callsTo('POST /pricing/quote')).toHaveLength(0);
    expect(screen.getByTestId('selection-summary')).toHaveTextContent('Sân 2 (C02)');
    expect(screen.getByTestId('selection-summary')).toHaveTextContent('15:30–16:30');
    expect(await cell('C02', 960)).toHaveAttribute('data-cell-state', 'selected');
    expect(params().get('court')).toBe(COURT_B.id);

    fireEvent.click(screen.getByTestId('booking-continue'));
    const dialog = await screen.findByRole('dialog', { name: 'Kiểm tra và giữ chỗ' });
    expect(params().get('step')).toBe('confirm');
    await quoteReady();
    expect(fake.callsTo('POST /pricing/quote')).toHaveLength(1);
    expect(within(dialog).getByTestId('confirm-target')).toHaveTextContent('Sân 2');
    expect(within(dialog).getByTestId('confirm-time')).toHaveTextContent('15:30–16:30');
    expect(screen.getByTestId('booking-total')).toHaveTextContent('80.000 đ');
    expect(screen.getByTestId('booking-deposit')).toHaveTextContent('24.000 đ');
    expect(screen.getByTestId('booking-hold-minutes')).toHaveTextContent('10 phút');

    fireEvent.click(confirmButton());
    await waitFor(() => {
      expect(navigation.push).toHaveBeenCalledWith(`/me/bookings/${BOOKING_ID}?created=1`);
    });
    const [call] = fake.callsTo('POST /bookings');
    expect(call?.body).toEqual({
      courtId: COURT_B.id,
      date: '2027-01-06',
      startTime: '15:30',
      endTime: '16:30',
      expectedFingerprint: BOOKING_QUOTE.fingerprint,
    });
    expect(keyOf(call)).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    // The booking is made: its key is not kept.
    expect(Object.keys(window.sessionStorage)).toEqual([]);
  });

  it('closes the dialog with Escape: no step in the address, focus back on "Tiếp tục"', async () => {
    api();
    at(`${SLOT}&court=${COURT_B.id}`);
    await renderSettled(<BookingView />);
    await screen.findByTestId('selection-summary');
    await chooseAndContinue();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(params().get('step')).toBeNull();
    });
    expect(params().get('start')).toBe('930');
    await waitFor(() => {
      expect(screen.getByTestId('booking-continue')).toHaveFocus();
    });
  });

  it('sends one request for a double click', async () => {
    const reply = deferredReply();
    const fake = api().on('POST /bookings', () => reply.promise);
    await renderSettled(<BookingView />);
    await chooseAndContinue();
    fireEvent.click(confirmButton());
    fireEvent.click(confirmButton());
    expect(confirmButton()).toBeDisabled();
    expect(confirmButton()).toHaveTextContent('Đang giữ chỗ…');
    await act(async () => {
      reply.resolve({ status: 201, body: booking() });
      await reply.promise;
    });
    await waitFor(() => {
      expect(navigation.push).toHaveBeenCalledTimes(1);
    });
    expect(fake.callsTo('POST /bookings')).toHaveLength(1);
  });

  it('retries an unknown outcome with the same key, also after a reload of the dialog', async () => {
    let attempts = 0;
    const fake = api().on('POST /bookings', () => {
      attempts += 1;
      return attempts < 3 ? apiError(503, 'SERVICE_BUSY') : { status: 201, body: booking() };
    });
    const first = await renderSettled(<BookingView />);
    await chooseAndContinue();
    fireEvent.click(confirmButton());
    expect(await screen.findByText('Chưa rõ kết quả giữ chỗ')).toBeInTheDocument();
    expect(confirmButton()).toHaveTextContent('Thử lại');

    // Reload: the address keeps the choice and the open step, sessionStorage the key.
    expect(params().get('step')).toBe('confirm');
    expect(params().get('court')).toBe(COURT_B.id);
    first.unmount();
    resetSessionStore();
    await renderSettled(<BookingView />);
    await screen.findByTestId('booking-confirm-dialog');
    await quoteReady();
    expect(screen.getByTestId('booking-unsettled')).toHaveTextContent(
      /lúc trước chưa nhận được kết quả/,
    );
    expect(confirmButton()).toHaveTextContent('Thử lại');
    fireEvent.click(confirmButton());
    expect(await screen.findByText('Chưa rõ kết quả giữ chỗ')).toBeInTheDocument();
    fireEvent.click(confirmButton());
    await waitFor(() => {
      expect(navigation.push).toHaveBeenCalledWith(`/me/bookings/${BOOKING_ID}?created=1`);
    });

    const keys = fake.callsTo('POST /bookings').map(keyOf);
    expect(keys).toHaveLength(3);
    expect(new Set(keys).size).toBe(1);
  });

  describe('an answer that got lost while the server held the slot', () => {
    /** Court B is taken from 15:30 now: by the very request whose answer got lost. */
    const TAKEN_MEANWHILE = {
      status: 200,
      body: availability({
        courts: [
          { ...COURT_A, freeRanges: [] },
          { ...COURT_B, freeRanges: [{ startMinute: 300, endMinute: 930 }] },
        ],
      }),
    };

    async function loseTheAnswer() {
      const fake = api().on('POST /bookings', apiError(503, 'SERVICE_BUSY'));
      const view = await renderSettled(<BookingView />);
      await chooseAndContinue();
      fireEvent.click(confirmButton());
      await screen.findByText('Chưa rõ kết quả giữ chỗ');
      return { fake, view };
    }

    async function checkResult() {
      const notice = await screen.findByTestId('booking-unanswered');
      expect(notice).toHaveTextContent('Yêu cầu đặt 15:30–16:30, 06/01/2027');
      fireEvent.click(within(notice).getByRole('button', { name: 'Kiểm tra kết quả' }));
    }

    it('finds the booking with the same request after the free courts are refreshed', async () => {
      const { fake, view } = await loseTheAnswer();
      fake.on('GET /availability', TAKEN_MEANWHILE);
      await refreshInBackground(view.queryClient);
      // The slot cannot be confirmed any more, so only the check is offered, and only once.
      expect(screen.queryByTestId('booking-confirm')).not.toBeInTheDocument();
      expect(screen.getAllByText('Chưa rõ kết quả đặt sân')).toHaveLength(1);

      fake.on('POST /bookings', { status: 201, body: booking() });
      await checkResult();
      await waitFor(() => {
        expect(navigation.push).toHaveBeenCalledWith(`/me/bookings/${BOOKING_ID}?created=1`);
      });
      const [sent, again] = fake.callsTo('POST /bookings');
      expect(keyOf(again)).toBe(keyOf(sent));
      expect(again?.body).toEqual(sent?.body);
    });

    it('finds it after a reload, too', async () => {
      const { view } = await loseTheAnswer();
      view.unmount();
      resetSessionStore();
      const fake = api()
        .on('GET /availability', TAKEN_MEANWHILE)
        .on('POST /bookings', { status: 201, body: booking() });
      await renderSettled(<BookingView />);
      await checkResult();
      await waitFor(() => {
        expect(navigation.push).toHaveBeenCalledWith(`/me/bookings/${BOOKING_ID}?created=1`);
      });
      expect(fake.callsTo('POST /bookings')).toHaveLength(1);
    });

    it('says the slot is gone when the request was never fulfilled', async () => {
      const { fake, view } = await loseTheAnswer();
      fake.on('GET /availability', TAKEN_MEANWHILE);
      await refreshInBackground(view.queryClient);
      fake.on('POST /bookings', apiError(409, 'BOOKING_SLOT_TAKEN'));
      await checkResult();
      expect(await screen.findByText('Khung giờ không còn trống')).toBeInTheDocument();
      expect(screen.queryByTestId('booking-unanswered')).not.toBeInTheDocument();
    });

    it('checks the first request even when another slot was chosen meanwhile', async () => {
      const { fake } = await loseTheAnswer();
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      });
      fireEvent.click(await cell('C02', 1080));
      expect(screen.getByTestId('selection-summary')).toHaveTextContent('18:00');
      fake.on('POST /bookings', { status: 201, body: booking() });
      await checkResult();
      await waitFor(() => {
        expect(navigation.push).toHaveBeenCalledWith(`/me/bookings/${BOOKING_ID}?created=1`);
      });
      const [sent, again] = fake.callsTo('POST /bookings');
      expect(again?.body).toEqual(sent?.body);
    });

    it('checks the first request with its original key if the same slot has a new price', async () => {
      const { fake, view } = await loseTheAnswer();
      fake.on('POST /pricing/quote', {
        status: 200,
        body: {
          ...BOOKING_QUOTE,
          totalAmount: 120_000,
          depositAmount: 36_000,
          remainingAmount: 84_000,
          fingerprint: FINGERPRINT_B,
        },
      });
      await refreshInBackground(view.queryClient);
      expect(screen.getByTestId('booking-total')).toHaveTextContent('120.000 đ');
      expect(confirmButton()).toBeDisabled();

      fake.on('POST /bookings', { status: 201, body: booking() });
      await checkResult();
      await waitFor(() => {
        expect(navigation.push).toHaveBeenCalledWith(`/me/bookings/${BOOKING_ID}?created=1`);
      });
      const [sent, again] = fake.callsTo('POST /bookings');
      expect(keyOf(again)).toBe(keyOf(sent));
      expect(again?.body).toEqual(sent?.body);
    });
  });

  it('a request without an answer in time: the outcome is unknown and the key is kept', async () => {
    jest.useFakeTimers({ advanceTimers: true });
    try {
      const fake = api().on('POST /bookings', () => new Promise(() => undefined));
      await renderSettled(<BookingView />);
      await chooseAndContinue();
      fireEvent.click(confirmButton());
      await act(async () => {
        await jest.advanceTimersByTimeAsync(20_000);
      });
      expect(await screen.findByText('Chưa rõ kết quả giữ chỗ')).toBeInTheDocument();
      expect(fake.callsTo('POST /bookings')[0]?.signal?.aborted).toBe(true);
      expect(Object.keys(window.sessionStorage)).toHaveLength(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('asks to confirm a changed price, then books it with a new key', async () => {
    const changed = {
      ...BOOKING_QUOTE,
      totalAmount: 120_000,
      depositAmount: 36_000,
      remainingAmount: 84_000,
      fingerprint: FINGERPRINT_B,
    };
    let attempts = 0;
    const fake = api().on('POST /bookings', () => {
      attempts += 1;
      return attempts === 1
        ? apiError(409, 'PRICE_CHANGED', { quote: changed })
        : { status: 201, body: booking({ totalAmount: 120_000 }) };
    });
    await renderSettled(<BookingView />);
    await chooseAndContinue();
    fireEvent.click(confirmButton());

    expect(await screen.findByText('Giá đã thay đổi')).toBeInTheDocument();
    expect(screen.getByText(/Tổng tiền trước đó 80\.000 đ, nay 120\.000 đ\./)).toBeInTheDocument();
    expect(screen.getByTestId('booking-total')).toHaveTextContent('120.000 đ');
    expect(screen.getByTestId('booking-deposit')).toHaveTextContent('36.000 đ');
    fireEvent.click(confirmButton());
    await waitFor(() => {
      expect(navigation.push).toHaveBeenCalled();
    });

    const [refused, accepted] = fake.callsTo('POST /bookings');
    expect(accepted?.body).toMatchObject({ expectedFingerprint: FINGERPRINT_B });
    expect(keyOf(accepted)).not.toBe(keyOf(refused));
  });

  it('a slot just taken: closes the dialog, refreshes the schedule and suggests slots near it', async () => {
    let lists = 0;
    const fake = api()
      .on('GET /availability', () => {
        lists += 1;
        return {
          status: 200,
          body:
            lists === 1
              ? availability()
              : availability({
                  courts: [
                    { ...COURT_A, freeRanges: [{ startMinute: 300, endMinute: 930 }] },
                    {
                      ...COURT_B,
                      freeRanges: [
                        { startMinute: 300, endMinute: 900 },
                        { startMinute: 1020, endMinute: 1380 },
                      ],
                    },
                  ],
                }),
        };
      })
      .on('POST /bookings', apiError(409, 'BOOKING_SLOT_TAKEN'));
    await renderSettled(<BookingView />);
    await chooseAndContinue();
    fireEvent.click(confirmButton());

    expect(await screen.findByText('Khung giờ vừa chọn không còn trống')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    await waitFor(() => {
      expect(params().get('step')).toBeNull();
    });
    expect(await cell('C02', 930)).toHaveAttribute('data-cell-state', 'busy');
    expect(
      scheduleRequests(fake).filter((query) => query.get('date') === '2027-01-06'),
    ).toHaveLength(2);

    // Nearest first, same length (60 min), never the slot that failed; the scope is stated.
    const section = await screen.findByTestId('alternatives');
    expect(section).toHaveTextContent('Tìm trong 2 sân của trang 1/1');
    const offered = [...section.querySelectorAll('[data-alternative]')].map((button) =>
      button.getAttribute('data-alternative'),
    );
    expect(offered[0]).toBe('C01-870');
    expect(offered).toContain('C02-1020');
    expect(offered).not.toContain('C02-930');
    expect(offered.length).toBeLessThanOrEqual(5);
    fireEvent.click(within(section).getByRole('button', { name: 'Sân 2 · 17:00–18:00' }));
    expect(screen.getByTestId('selection-summary')).toHaveTextContent('17:00–18:00');
    expect(screen.queryByTestId('booking-conflict')).not.toBeInTheDocument();
  });

  it('the pending limit: names it and links to my bookings', async () => {
    api().on('POST /bookings', apiError(409, 'PENDING_LIMIT_REACHED', { limit: 2 }));
    await renderSettled(<BookingView />);
    await chooseAndContinue();
    fireEvent.click(confirmButton());
    expect(await screen.findByText('Đã đạt số lượt giữ chỗ tối đa')).toBeInTheDocument();
    expect(screen.getByText(/2 lượt giữ chỗ chờ đặt cọc/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Xem lịch đặt của tôi' })).toHaveAttribute(
      'href',
      '/me/bookings',
    );
  });

  it('never offers a price that failed to load, and never an older choice’s price', async () => {
    const slow = deferredReply();
    api().on('POST /pricing/quote', (call) =>
      (call.body as { startTime: string }).startTime === '15:30'
        ? slow.promise
        : apiError(422, 'PRICE_TABLE_INCOMPLETE'),
    );
    await renderSettled(<BookingView />);
    fireEvent.click(await cell('C02', 930));
    fireEvent.click(screen.getByTestId('booking-continue'));
    await screen.findByTestId('booking-confirm-dialog');
    expect(confirmButton()).toBeDisabled();
    // Back to the schedule before the price arrives, another start, continue again.
    fireEvent.click(screen.getByRole('button', { name: 'Quay lại chọn giờ' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    fireEvent.click(await cell('C02', 960));
    fireEvent.click(screen.getByTestId('booking-continue'));
    expect(await screen.findByText('Chưa tính được giá')).toBeInTheDocument();
    await act(async () => {
      slow.resolve({ status: 200, body: BOOKING_QUOTE });
      await slow.promise;
    });
    expect(screen.queryByTestId('booking-quote')).not.toBeInTheDocument();
    expect(confirmButton()).toBeDisabled();
  });

  it('keeps keys per account: another customer never reuses one', async () => {
    const first = api().on('POST /bookings', apiError(503, 'SERVICE_BUSY'));
    const view = await renderSettled(<BookingView />);
    await chooseAndContinue();
    fireEvent.click(confirmButton());
    await screen.findByText('Chưa rõ kết quả giữ chỗ');
    const firstKey = keyOf(first.callsTo('POST /bookings')[0]);
    view.unmount();

    // Someone else signs in in this tab and opens the same slot at the same price.
    resetSessionStore();
    const second = api(OTHER_CUSTOMER).on('POST /bookings', { status: 201, body: booking() });
    await renderSettled(<BookingView />);
    await screen.findByTestId('booking-confirm-dialog');
    await quoteReady();
    expect(screen.queryByTestId('booking-unsettled')).not.toBeInTheDocument();
    fireEvent.click(confirmButton());
    await waitFor(() => {
      expect(second.callsTo('POST /bookings')).toHaveLength(1);
    });
    expect(keyOf(second.callsTo('POST /bookings')[0])).not.toBe(firstKey);
  });

  it('a reload on a slot taken meanwhile: no dialog, the choice is marked stale with suggestions', async () => {
    api().on('GET /availability', {
      status: 200,
      body: availability({
        courts: [
          { ...COURT_A, freeRanges: [{ startMinute: 300, endMinute: 1380 }] },
          { ...COURT_B, freeRanges: [{ startMinute: 300, endMinute: 930 }] },
        ],
      }),
    });
    at(`${SLOT}&court=${COURT_B.id}&step=confirm`);
    await renderSettled(<BookingView />);
    expect(await screen.findByTestId('booking-stale')).toHaveTextContent('15:30–16:30');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => {
      expect(params().get('step')).toBeNull();
    });
    const offered = [
      ...(await screen.findByTestId('alternatives')).querySelectorAll('[data-alternative]'),
    ].map((button) => button.getAttribute('data-alternative'));
    expect(offered[0]).toBe('C01-930');
  });

  it('starts on the Vietnam date of the server, not the device date', async () => {
    // 2027-01-04 20:00 UTC on the device clock is already 2027-01-05 03:00 in Vietnam.
    jest.useFakeTimers({ advanceTimers: true, now: new Date('2027-01-04T20:00:00Z') });
    try {
      const fake = api().on('GET /availability', {
        status: 200,
        body: availability({ date: '2027-01-05' }),
      });
      at('');
      await renderSettled(<BookingView />);
      await waitFor(() => {
        expect(scheduleRequests(fake).map((query) => query.get('date'))).toEqual(['2027-01-05']);
      });
      expect(screen.getByLabelText('Ngày (giờ Việt Nam)')).toHaveValue('2027-01-05');
      expect(screen.getByLabelText('Ngày (giờ Việt Nam)')).toHaveAttribute('min', '2027-01-05');
      // Before the answer the field allows today + 60 days; the answer's window replaces it.
      await waitFor(() => {
        expect(screen.getByLabelText('Ngày (giờ Việt Nam)')).toHaveAttribute('max', '2027-01-19');
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('a rapid change of date asks only for the date the customer stops on', async () => {
    const fake = api().on('GET /availability', (call) => {
      const date = new URLSearchParams(call.path.split('?')[1]).get('date') ?? '';
      return { status: 200, body: availability({ date }) };
    });
    at('date=2027-01-06');
    await renderSettled(<BookingView />);
    await cell('C02', 930);
    const next = screen.getByRole('button', { name: 'Ngày sau' });
    fireEvent.click(next);
    fireEvent.click(next);
    fireEvent.click(next);
    await waitFor(() => {
      expect(params().get('date')).toBe('2027-01-09');
    });
    await waitFor(() => {
      expect(scheduleRequests(fake).map((query) => query.get('date'))).toEqual([
        '2027-01-06',
        '2027-01-09',
      ]);
    });
    // Nothing of 06/01 is shown as if it were 09/01.
    expect(screen.getByRole('grid')).toHaveAccessibleName(
      'Lịch trống ngày 2027-01-09, giờ Việt Nam',
    );
  });

  it('returns from an outdated page without losing the court search', async () => {
    at('date=2027-01-06&page=2&q=C02');
    const fake = api().on('GET /availability', {
      status: 200,
      body: availability({
        courts: [],
        pagination: { page: 2, pageSize: 10, totalItems: 1, totalPages: 1 },
      }),
    });
    await renderSettled(<BookingView />);
    const first = await screen.findByRole('button', { name: 'Về trang đầu' });
    fake.on('GET /availability', { status: 200, body: availability() });
    fireEvent.click(first);
    await screen.findByTestId('court-range');
    expect(params().get('page')).toBeNull();
    expect(params().get('q')).toBe('C02');
  });

  it('pages through many courts and searches only when asked', async () => {
    const fake = api().on('GET /availability', (call) => {
      const query = new URLSearchParams(call.path.split('?')[1]);
      const page = Number(query.get('page'));
      const q = query.get('q');
      if (q !== null) {
        return {
          status: 200,
          body: availability({
            courts: [{ ...COURT_B, freeRanges: [{ startMinute: 300, endMinute: 1380 }] }],
            pagination: { page: 1, pageSize: 10, totalItems: 1, totalPages: 1 },
          }),
        };
      }
      const courts = Array.from({ length: page === 3 ? 3 : 10 }, (_unused, index) => {
        const n = (page - 1) * 10 + index + 1;
        return {
          id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
          code: `C${String(n).padStart(2, '0')}`,
          name: `Sân ${String(n)}`,
          freeRanges: [{ startMinute: 300, endMinute: 1380 }],
        };
      });
      return {
        status: 200,
        body: availability({
          courts,
          pagination: { page, pageSize: 10, totalItems: 23, totalPages: 3 },
        }),
      };
    });
    at('date=2027-01-06');
    await renderSettled(<BookingView />);
    expect(await screen.findByTestId('court-range')).toHaveTextContent(
      'Sân 1–10 trên 23 · trang 1/3',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Trang sau' }));
    await waitFor(() => {
      expect(screen.getByTestId('court-range')).toHaveTextContent('Sân 21–23 trên 23 · trang 3/3');
    });
    expect(params().get('page')).toBe('3');
    expect(screen.getByRole('button', { name: 'Trang sau' })).toBeDisabled();
    expect(await cell('C23', 600)).toHaveAttribute('data-cell-state', 'start');

    // Typing asks nothing; "Tìm" asks once, from page 1.
    const before = scheduleRequests(fake).length;
    fireEvent.change(screen.getByLabelText('Tìm sân theo tên hoặc mã'), {
      target: { value: '  mái che ' },
    });
    expect(scheduleRequests(fake)).toHaveLength(before);
    fireEvent.click(screen.getByRole('button', { name: 'Tìm' }));
    await waitFor(() => {
      expect(screen.getByTestId('court-range')).toHaveTextContent('Sân 1–1 trên 1');
    });
    const searches = scheduleRequests(fake).slice(before);
    expect(searches).toHaveLength(1);
    expect(searches[0]?.get('q')).toBe('mái che');
    expect(searches[0]?.get('page')).toBe('1');
    expect(params().get('q')).toBe('mái che');
    expect(params().get('page')).toBeNull();
  });

  it('says so when no court matches, when the page is full, and when the schedule fails to load', async () => {
    let answer: 'empty' | 'full' | 'error' = 'empty';
    api().on('GET /availability', () =>
      answer === 'error'
        ? apiError(503, 'SERVICE_BUSY')
        : {
            status: 200,
            body: availability(
              answer === 'empty'
                ? {
                    courts: [],
                    pagination: { page: 1, pageSize: 10, totalItems: 0, totalPages: 0 },
                  }
                : {
                    courts: [
                      { ...COURT_A, freeRanges: [] },
                      { ...COURT_B, freeRanges: [{ startMinute: 1350, endMinute: 1380 }] },
                    ],
                  },
            ),
          },
    );
    at('date=2027-01-06&q=zz');
    const first = await renderSettled(<BookingView />);
    expect(
      await screen.findByText('Không tìm thấy sân nào có “zz”. Thử từ khóa khác hoặc bỏ tìm.'),
    ).toBeInTheDocument();
    first.unmount();

    answer = 'full';
    at('date=2027-01-06');
    const second = await renderSettled(<BookingView />);
    expect(await screen.findByTestId('schedule-full')).toBeInTheDocument();
    // 30 free minutes before closing: free, but too short to start (minimum 60).
    expect(await cell('C02', 1350)).toHaveAttribute('data-cell-state', 'short');
    second.unmount();

    // A network-type failure is retried once (about a second later), then shown with "Thử lại".
    answer = 'error';
    await renderSettled(<BookingView />);
    expect(
      await screen.findByText('Chưa tải được lịch sân', undefined, { timeout: 4000 }),
    ).toBeInTheDocument();
    answer = 'full';
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByTestId('schedule-full')).toBeInTheDocument();
  });

  it('per-court view: the same slots and actions as the grid', async () => {
    const fake = api();
    at('date=2027-01-06');
    await renderSettled(<BookingView />);
    await cell('C02', 930);
    fireEvent.click(screen.getByRole('button', { name: 'Theo sân' }));
    const list = await screen.findByTestId('court-slot-list');
    fireEvent.change(within(list).getByLabelText('Sân'), { target: { value: COURT_A.id } });
    // C01 is taken 15:30–16:30: 15:00 cannot start (needs 60 min), 15:30 is not offered.
    expect(
      within(list).queryByRole('button', { name: 'Sân 1, bắt đầu 15:00' }),
    ).not.toBeInTheDocument();
    expect(
      within(list).queryByRole('button', { name: 'Sân 1, bắt đầu 15:30' }),
    ).not.toBeInTheDocument();
    fireEvent.click(within(list).getByRole('button', { name: 'Sân 1, bắt đầu 16:30' }));
    expect(
      within(list).getByRole('button', { name: 'Sân 1, bắt đầu 16:30, đang chọn' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('selection-summary')).toHaveTextContent('Sân 1 (C01)');
    fireEvent.change(screen.getByLabelText('Thời lượng'), { target: { value: '120' } });
    expect(screen.getByTestId('selection-summary')).toHaveTextContent('16:30–18:30');
    expect(fake.callsTo('POST /pricing/quote')).toHaveLength(0);
  });

  it('stays open when a background refresh of the opening hours fails', async () => {
    const fake = api();
    const { queryClient } = await renderSettled(<BookingView />);
    await cell('C02', 930);
    fake.on('GET /pricing/hours', apiError(500, 'INTERNAL_ERROR'));
    await refreshInBackground(queryClient);
    expect(screen.queryByText('Chưa tải được giờ mở cửa')).not.toBeInTheDocument();
    await cell('C02', 930);
  });
});
