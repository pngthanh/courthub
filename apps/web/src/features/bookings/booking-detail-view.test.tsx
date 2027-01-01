import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { resetSessionStore } from '@/lib/auth/session-store';
import { apiError, CUSTOMER, FakeApi, sessionReply } from '@/test-support/fake-api';
import { BOOKING_ID, bookingDetail } from '@/test-support/m6-fixtures';
import { navigation } from '@/test-support/next-navigation';
import { renderSettled } from '@/test-support/render';
import { BookingDetailView, historyText, holdAnnouncement } from './booking-detail-view';
import { EXPIRY_RECHECK_MS } from './use-bookings';

jest.mock('next/navigation', () => jest.requireActual('../../test-support/next-navigation').mock);

const ROUTE = `GET /me/bookings/${BOOKING_ID}`;

describe('BookingDetailView', () => {
  beforeEach(() => {
    resetSessionStore();
    navigation.reset(`/me/bookings/${BOOKING_ID}`, 'created=1');
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('shows the code, the amounts, the history and a countdown from the server clock', async () => {
    // The device clock is an hour ahead of the server: the countdown still shows 10 minutes.
    jest.useFakeTimers({ now: new Date('2027-01-05T04:00:00.000Z'), advanceTimers: true });
    new FakeApi()
      .on('POST /auth/refresh', sessionReply(CUSTOMER))
      .on(ROUTE, { status: 200, body: bookingDetail() });
    await renderSettled(<BookingDetailView id={BOOKING_ID} />);

    expect(await screen.findByTestId('booking-code')).toHaveTextContent('CH7K3M9Q2X');
    expect(screen.getByTestId('booking-created')).toHaveTextContent('Đã giữ chỗ');
    expect(screen.getByTestId('booking-status')).toHaveTextContent('Đang giữ chỗ, chờ đặt cọc');
    expect(screen.getByTestId('detail-total')).toHaveTextContent('80.000 đ');
    expect(screen.getByTestId('detail-deposit')).toHaveTextContent('24.000 đ');
    expect(screen.getByTestId('detail-paid')).toHaveTextContent('0 đ');
    expect(screen.getByTestId('detail-due')).toHaveTextContent('80.000 đ');
    expect(screen.getByTestId('booking-history')).toHaveTextContent('Tạo lượt đặt → Chờ đặt cọc');
    expect(screen.getByTestId('hold-countdown')).toHaveTextContent(/^(10:00|9:59)$/);
    // No payment button: online deposit is not part of this version.
    expect(screen.queryByRole('button', { name: /thanh toán|đặt cọc/i })).not.toBeInTheDocument();
    expect(screen.getByText(/Thanh toán cọc trực tuyến chưa có/)).toBeInTheDocument();
  });

  it('asks the server again when the count reaches 0 and shows the hold as ended', async () => {
    // Opened with 10 seconds left of the hold: playing the whole 10 minutes tick by tick takes
    // longer than the time limit of a test on a slow machine.
    jest.useFakeTimers({ now: new Date('2027-01-05T03:09:50.000Z'), advanceTimers: true });
    let calls = 0;
    const api = new FakeApi().on('POST /auth/refresh', sessionReply(CUSTOMER)).on(ROUTE, () => {
      calls += 1;
      return {
        status: 200,
        body:
          calls === 1
            ? bookingDetail({ serverTime: '2027-01-05T03:09:50.000Z' })
            : bookingDetail({ holdActive: false, serverTime: '2027-01-05T03:10:01.000Z' }),
      };
    });
    await renderSettled(<BookingDetailView id={BOOKING_ID} />);
    await screen.findByTestId('hold-active');
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });
    expect(await screen.findByTestId('hold-ended')).toHaveTextContent(
      'Hết giờ giữ chỗ, đang chờ hệ thống xác nhận',
    );
    expect(screen.getByTestId('booking-status')).toHaveTextContent(
      'Hết giờ giữ chỗ, đang chờ xác nhận',
    );
    expect(api.callsTo(ROUTE)).toHaveLength(2);
  });

  it('keeps asking while the hold has ended, and shows EXPIRED only once the server says so', async () => {
    jest.useFakeTimers({ now: new Date('2027-01-05T03:10:05.000Z'), advanceTimers: true });
    let calls = 0;
    const ended = { holdActive: false, serverTime: '2027-01-05T03:10:05.000Z' };
    const api = new FakeApi().on('POST /auth/refresh', sessionReply(CUSTOMER)).on(ROUTE, () => {
      calls += 1;
      if (calls < 3) {
        return { status: 200, body: bookingDetail(ended) };
      }
      const expired = bookingDetail({ ...ended, status: 'EXPIRED' });
      return {
        status: 200,
        body: {
          ...expired,
          history: [
            ...expired.history,
            {
              fromStatus: 'PENDING_DEPOSIT',
              toStatus: 'EXPIRED',
              actorType: 'SYSTEM',
              reasonCode: 'HOLD_EXPIRED',
              at: '2027-01-05T03:10:30.000Z',
            },
          ],
        },
      };
    });
    await renderSettled(<BookingDetailView id={BOOKING_ID} />);
    expect(await screen.findByTestId('hold-ended')).toBeInTheDocument();
    expect(screen.queryByTestId('hold-expired')).not.toBeInTheDocument();
    // Opened right after booking (?created=1), but the hold is over: no "Đã giữ chỗ" notice.
    expect(screen.queryByTestId('booking-created')).not.toBeInTheDocument();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(EXPIRY_RECHECK_MS);
    });
    expect(api.callsTo(ROUTE)).toHaveLength(2);
    expect(screen.queryByTestId('hold-expired')).not.toBeInTheDocument();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(EXPIRY_RECHECK_MS);
    });
    expect(await screen.findByTestId('hold-expired')).toHaveTextContent('Hết hạn giữ chỗ');
    expect(screen.getByTestId('booking-status')).toHaveTextContent('Hết hạn giữ chỗ');
    // Final: no more requests.
    await act(async () => {
      await jest.advanceTimersByTimeAsync(EXPIRY_RECHECK_MS * 3);
    });
    expect(api.callsTo(ROUTE)).toHaveLength(3);
  });

  it('a failed refresh keeps the booking on screen with a warning; "Làm mới" asks again', async () => {
    let calls = 0;
    const api = new FakeApi().on('POST /auth/refresh', sessionReply(CUSTOMER)).on(ROUTE, () => {
      calls += 1;
      return calls === 2 ? apiError(429, 'RATE_LIMITED') : { status: 200, body: bookingDetail() };
    });
    await renderSettled(<BookingDetailView id={BOOKING_ID} />);
    await screen.findByTestId('booking-code');
    expect(screen.getByTestId('booking-synced')).toHaveTextContent('Cập nhật lúc 10:00');
    expect(screen.getByRole('link', { name: 'Đặt thêm sân' })).toHaveAttribute('href', '/booking');
    fireEvent.click(screen.getByRole('button', { name: 'Làm mới trạng thái' }));
    expect(await screen.findByTestId('booking-refresh-failed')).toBeInTheDocument();
    expect(screen.getByTestId('booking-code')).toHaveTextContent('CH7K3M9Q2X');
    fireEvent.click(screen.getByRole('button', { name: 'Làm mới trạng thái' }));
    await waitFor(() => {
      expect(screen.queryByTestId('booking-refresh-failed')).not.toBeInTheDocument();
    });
    expect(api.callsTo(ROUTE)).toHaveLength(3);
  });

  it('announces the hold to screen readers at a few moments only', () => {
    expect(holdAnnouncement(10 * 60_000)).toBeUndefined();
    expect(holdAnnouncement(5 * 60_000 + 1)).toBeUndefined();
    expect(holdAnnouncement(4 * 60_000)).toBe('Còn dưới 5 phút giữ chỗ.');
    expect(holdAnnouncement(30_000)).toBe('Còn dưới 1 phút giữ chỗ.');
    expect(holdAnnouncement(0)).toBe('Đã hết thời gian giữ chỗ. Đang kiểm tra lại với hệ thống.');
  });

  it('asks again when the tab comes back into view', async () => {
    const api = new FakeApi()
      .on('POST /auth/refresh', sessionReply(CUSTOMER))
      .on(ROUTE, { status: 200, body: bookingDetail() });
    await renderSettled(<BookingDetailView id={BOOKING_ID} />);
    await screen.findByTestId('hold-active');
    expect(api.callsTo(ROUTE)).toHaveLength(1);
    // Browsers fire visibilitychange on the document and it bubbles to the window.
    fireEvent(document, new Event('visibilitychange', { bubbles: true }));
    await waitFor(() => {
      expect(api.callsTo(ROUTE).length).toBeGreaterThanOrEqual(2);
    });
  });

  it('words the history without codes', () => {
    expect(
      historyText({
        fromStatus: 'PENDING_DEPOSIT',
        toStatus: 'EXPIRED',
        actorType: 'SYSTEM',
        reasonCode: 'HOLD_EXPIRED',
        at: '2027-01-05T03:10:00.000Z',
      }),
    ).toBe('Hết thời gian giữ chỗ → Hết hạn giữ chỗ (hệ thống)');
    expect(
      historyText({
        fromStatus: 'CONFIRMED',
        toStatus: 'CANCELLED',
        actorType: 'USER',
        reasonCode: 'SOMETHING_LATER',
        at: '2027-01-05T03:10:00.000Z',
      }),
    ).toBe('Cập nhật trạng thái → Đã hủy');
  });

  it('says a booking of someone else, or a wrong id, is not found', async () => {
    new FakeApi()
      .on('POST /auth/refresh', sessionReply(CUSTOMER))
      .on(ROUTE, apiError(404, 'NOT_FOUND'));
    await renderSettled(<BookingDetailView id={BOOKING_ID} />);
    expect(await screen.findByText('Không tìm thấy lượt đặt')).toBeInTheDocument();
    expect(screen.queryByTestId('booking-created')).not.toBeInTheDocument();
  });
});
