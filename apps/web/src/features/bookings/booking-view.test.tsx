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

jest.mock('next/navigation', () => jest.requireActual('../../test-support/next-navigation').mock);

const SLOT = 'date=2027-01-06&start=930&end=990';

function api(user: object = CUSTOMER): FakeApi {
  return new FakeApi()
    .on('POST /auth/refresh', sessionReply(user))
    .on('GET /pricing/hours', { status: 200, body: HOURS })
    .on('GET /availability', { status: 200, body: availability() })
    .on('POST /pricing/quote', { status: 200, body: BOOKING_QUOTE });
}

function confirmButton(): HTMLElement {
  return screen.getByTestId('booking-confirm');
}

async function ready(): Promise<void> {
  await screen.findByTestId('booking-quote');
  await waitFor(() => {
    expect(confirmButton()).toBeEnabled();
  });
}

function pickCourt(code: string): void {
  const option = document.querySelector(`[data-court-option="${code}"] input`);
  if (option === null) {
    throw new Error(`court ${code} not listed`);
  }
  fireEvent.click(option);
}

function keyOf(call: RecordedCall | undefined): string | undefined {
  return call?.headers['Idempotency-Key'];
}

describe('BookingView', () => {
  beforeEach(() => {
    resetSessionStore();
    window.sessionStorage.clear();
    forgetAllIntents();
    navigation.reset('/booking', SLOT);
  });

  it('acceptance: shows the price, deposit and hold, then books with a key and opens the booking', async () => {
    const fake = api().on('POST /bookings', { status: 201, body: booking() });
    await renderSettled(<BookingView />);
    await screen.findByTestId('court-picker');
    // Court A is taken 15:30–16:30, court B is free.
    expect(document.querySelector('[data-court-option="C01"]')).toHaveAttribute(
      'data-free',
      'false',
    );
    expect(document.querySelector('[data-court-option="C02"]')).toHaveAttribute(
      'data-free',
      'true',
    );
    expect(confirmButton()).toBeDisabled();
    pickCourt('C02');
    await ready();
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

  it('sends one request for a double click', async () => {
    const reply = deferredReply();
    const fake = api().on('POST /bookings', () => reply.promise);
    await renderSettled(<BookingView />);
    await screen.findByTestId('court-picker');
    pickCourt('C02');
    await ready();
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

  it('retries an unknown outcome with the same key, also after a reload', async () => {
    let attempts = 0;
    const fake = api().on('POST /bookings', () => {
      attempts += 1;
      return attempts < 3 ? apiError(503, 'SERVICE_BUSY') : { status: 201, body: booking() };
    });
    const first = await renderSettled(<BookingView />);
    await screen.findByTestId('court-picker');
    pickCourt('C02');
    await ready();
    fireEvent.click(confirmButton());
    expect(await screen.findByText('Chưa rõ kết quả đặt sân')).toBeInTheDocument();
    expect(confirmButton()).toHaveTextContent('Thử lại');

    // Reload: the choice comes back from the address, the key from sessionStorage.
    expect(window.location.search).toBe(`?${SLOT}&court=${COURT_B.id}`);
    first.unmount();
    resetSessionStore();
    navigation.reset('/booking', window.location.search.slice(1));
    await renderSettled(<BookingView />);
    await ready();
    expect(screen.getByText(/lúc trước chưa nhận được kết quả/)).toBeInTheDocument();
    fireEvent.click(confirmButton());
    expect(await screen.findByText('Chưa rõ kết quả đặt sân')).toBeInTheDocument();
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
      await screen.findByTestId('court-picker');
      pickCourt('C02');
      await ready();
      fireEvent.click(confirmButton());
      await screen.findByText('Chưa rõ kết quả đặt sân');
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
      expect(confirmButton()).toBeDisabled();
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
      navigation.reset('/booking', window.location.search.slice(1));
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
      fireEvent.change(screen.getByLabelText('Giờ bắt đầu'), { target: { value: '1080' } });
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
    await screen.findByTestId('court-picker');
    pickCourt('C02');
    await ready();
    fireEvent.click(confirmButton());

    expect(await screen.findByText('Giá đã thay đổi')).toBeInTheDocument();
    expect(screen.getByText('Tổng tiền trước đó 80.000 đ, nay 120.000 đ.')).toBeInTheDocument();
    expect(screen.getByTestId('booking-total')).toHaveTextContent('120.000 đ');
    fireEvent.click(confirmButton());
    await waitFor(() => {
      expect(navigation.push).toHaveBeenCalled();
    });

    const [refused, accepted] = fake.callsTo('POST /bookings');
    expect(accepted?.body).toMatchObject({ expectedFingerprint: FINGERPRINT_B });
    expect(keyOf(accepted)).not.toBe(keyOf(refused));
  });

  it('a slot just taken: says so, drops the court and reloads the free courts', async () => {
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
                    { ...COURT_A, freeRanges: [] },
                    { ...COURT_B, freeRanges: [{ startMinute: 300, endMinute: 930 }] },
                  ],
                }),
        };
      })
      .on('POST /bookings', apiError(409, 'BOOKING_SLOT_TAKEN'));
    await renderSettled(<BookingView />);
    await screen.findByTestId('court-picker');
    pickCourt('C02');
    await ready();
    fireEvent.click(confirmButton());

    expect(await screen.findByText('Khung giờ không còn trống')).toBeInTheDocument();
    await waitFor(() => {
      expect(document.querySelector('[data-court-option="C02"]')).toHaveAttribute(
        'data-free',
        'false',
      );
    });
    expect(confirmButton()).toBeDisabled();
    expect(fake.callsTo('GET /availability?date=2027-01-06&page=1&pageSize=50')).toHaveLength(2);
  });

  it('the pending limit: names it and links to my bookings', async () => {
    api().on('POST /bookings', apiError(409, 'PENDING_LIMIT_REACHED', { limit: 2 }));
    await renderSettled(<BookingView />);
    await screen.findByTestId('court-picker');
    pickCourt('C02');
    await ready();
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
    let quotes = 0;
    api().on('POST /pricing/quote', (call) => {
      quotes += 1;
      if (quotes === 1) {
        return slow.promise;
      }
      return (call.body as { startTime: string }).startTime === '16:00'
        ? apiError(422, 'PRICE_TABLE_INCOMPLETE')
        : { status: 200, body: BOOKING_QUOTE };
    });
    await renderSettled(<BookingView />);
    await screen.findByTestId('court-picker');
    pickCourt('C02');
    // Another start before the first price arrives.
    fireEvent.change(screen.getByLabelText('Giờ bắt đầu'), { target: { value: '960' } });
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
    await screen.findByTestId('court-picker');
    pickCourt('C02');
    await ready();
    fireEvent.click(confirmButton());
    await screen.findByText('Chưa rõ kết quả đặt sân');
    const firstKey = keyOf(first.callsTo('POST /bookings')[0]);
    view.unmount();

    // Someone else signs in in this tab and picks the same slot at the same price.
    resetSessionStore();
    const second = api(OTHER_CUSTOMER).on('POST /bookings', { status: 201, body: booking() });
    await renderSettled(<BookingView />);
    await screen.findByTestId('court-picker');
    pickCourt('C02');
    await ready();
    expect(screen.queryByText(/lúc trước chưa nhận được kết quả/)).not.toBeInTheDocument();
    fireEvent.click(confirmButton());
    await waitFor(() => {
      expect(second.callsTo('POST /bookings')).toHaveLength(1);
    });
    expect(keyOf(second.callsTo('POST /bookings')[0])).not.toBe(firstKey);
  });

  it('stays open when a background refresh of the opening hours fails', async () => {
    const fake = api();
    const { queryClient } = await renderSettled(<BookingView />);
    await screen.findByTestId('court-picker');
    fake.on('GET /pricing/hours', apiError(500, 'INTERNAL_ERROR'));
    await refreshInBackground(queryClient);
    expect(screen.queryByText('Chưa tải được giờ mở cửa')).not.toBeInTheDocument();
    await screen.findByTestId('court-picker');
  });
});
