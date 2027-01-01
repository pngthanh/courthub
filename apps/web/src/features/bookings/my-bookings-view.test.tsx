import { act, fireEvent, screen, within } from '@testing-library/react';
import { resetSessionStore } from '@/lib/auth/session-store';
import { CUSTOMER, FakeApi, sessionReply } from '@/test-support/fake-api';
import { booking } from '@/test-support/m6-fixtures';
import { navigation } from '@/test-support/next-navigation';
import { renderSettled } from '@/test-support/render';
import { MyBookingsView, myBookingsHref, readMyBookingsParams } from './my-bookings-view';
import { EXPIRY_RECHECK_MS } from './use-bookings';

jest.mock('next/navigation', () => jest.requireActual('../../test-support/next-navigation').mock);

function pageOf(items: object[], totalPages = 1) {
  return {
    status: 200,
    body: {
      items,
      pagination: { page: 1, pageSize: 10, totalItems: items.length, totalPages },
      serverTime: '2027-01-05T03:00:00.000Z',
    },
  };
}

describe('MyBookingsView', () => {
  beforeEach(() => {
    resetSessionStore();
    navigation.reset('/me/bookings');
  });

  it('lists my bookings with code, state, court, time and total', async () => {
    new FakeApi().on('POST /auth/refresh', sessionReply(CUSTOMER)).on(
      'GET /me/bookings',
      pageOf([
        booking(),
        booking({
          id: '8d8d8d8d-8d8d-4d8d-8d8d-8d8d8d8d8d8d',
          code: 'CHAAAA2222',
          holdActive: false,
        }),
      ]),
    );
    await renderSettled(<MyBookingsView />);
    const list = await screen.findByTestId('my-bookings');
    expect(list).toHaveTextContent('CH7K3M9Q2X');
    expect(list).toHaveTextContent('Sân 2');
    expect(list).toHaveTextContent('15:30–16:30');
    expect(list).toHaveTextContent('Tổng 80.000 đ');
    expect(list).toHaveTextContent('Đang giữ chỗ, chờ đặt cọc');
    // An ended hold no longer reads as held, but EXPIRED only once the server says so (M7).
    expect(list).toHaveTextContent('Hết giờ giữ chỗ, đang chờ xác nhận');
    expect(screen.getByRole('link', { name: /CH7K3M9Q2X/ })).toHaveAttribute(
      'href',
      '/me/bookings/9c9c9c9c-9c9c-4c9c-8c9c-9c9c9c9c9c9c',
    );
  });

  it('says which bookings of how many are shown, with the hold left from the server clock', async () => {
    jest.useFakeTimers({ now: new Date('2027-01-05T05:00:00.000Z'), advanceTimers: true });
    try {
      navigation.reset('/me/bookings', 'page=2');
      new FakeApi().on('POST /auth/refresh', sessionReply(CUSTOMER)).on('GET /me/bookings', {
        status: 200,
        body: {
          items: [booking({ serverTime: '2027-01-05T03:04:00.000Z' })],
          pagination: { page: 2, pageSize: 10, totalItems: 11, totalPages: 2 },
          serverTime: '2027-01-05T03:04:00.000Z',
        },
      });
      await renderSettled(<MyBookingsView />);
      expect(await screen.findByTestId('my-bookings-range')).toHaveTextContent(
        'Lượt 11–11 trên 11',
      );
      // Six minutes left by the server's clock, whatever the device says.
      expect(screen.getByTestId('list-hold-left')).toHaveTextContent(
        /Cọc 24\.000 đ trong (6:00|5:59)/,
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it('a page past the end offers the first page', async () => {
    navigation.reset('/me/bookings', 'page=9');
    new FakeApi().on('POST /auth/refresh', sessionReply(CUSTOMER)).on('GET /me/bookings', {
      status: 200,
      body: {
        items: [],
        pagination: { page: 9, pageSize: 10, totalItems: 3, totalPages: 1 },
        serverTime: '2027-01-05T03:00:00.000Z',
      },
    });
    await renderSettled(<MyBookingsView />);
    expect(await screen.findByRole('link', { name: 'Về trang đầu' })).toHaveAttribute(
      'href',
      '/me/bookings',
    );
  });

  it('asks again while a hold has ended and the server has not confirmed it yet', async () => {
    jest.useFakeTimers({ advanceTimers: true });
    try {
      let calls = 0;
      const api = new FakeApi()
        .on('POST /auth/refresh', sessionReply(CUSTOMER))
        .on('GET /me/bookings', () => {
          calls += 1;
          return pageOf([
            booking(calls === 1 ? { holdActive: false } : { holdActive: false, status: 'EXPIRED' }),
          ]);
        });
      await renderSettled(<MyBookingsView />);
      expect(await screen.findByTestId('my-bookings')).toHaveTextContent(
        'Hết giờ giữ chỗ, đang chờ xác nhận',
      );
      await act(async () => {
        await jest.advanceTimersByTimeAsync(EXPIRY_RECHECK_MS);
      });
      // Inside the list: the status filter has an option with the same words.
      expect(
        await within(screen.getByTestId('my-bookings')).findByText('Hết hạn giữ chỗ'),
      ).toBeInTheDocument();
      await act(async () => {
        await jest.advanceTimersByTimeAsync(EXPIRY_RECHECK_MS * 2);
      });
      expect(api.calls.filter((call) => call.path.startsWith('/me/bookings'))).toHaveLength(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('says what to do when there is nothing yet', async () => {
    new FakeApi()
      .on('POST /auth/refresh', sessionReply(CUSTOMER))
      .on('GET /me/bookings', pageOf([], 0));
    await renderSettled(<MyBookingsView />);
    expect(await screen.findByText('Bạn chưa có lượt đặt sân nào.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Đặt sân ngay' })).toHaveAttribute('href', '/booking');
  });

  it('leads back from a page past the last one instead of saying there are no bookings', async () => {
    navigation.reset('/me/bookings', 'status=CONFIRMED&page=2');
    new FakeApi().on('POST /auth/refresh', sessionReply(CUSTOMER)).on('GET /me/bookings', {
      status: 200,
      body: {
        items: [],
        pagination: { page: 2, pageSize: 10, totalItems: 10, totalPages: 1 },
        serverTime: '2027-01-05T03:00:00.000Z',
      },
    });
    await renderSettled(<MyBookingsView />);
    expect(await screen.findByText('Trang này không còn lượt đặt nào')).toBeInTheDocument();
    expect(screen.queryByText(/Không có lượt đặt nào/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Về trang đầu' })).toHaveAttribute(
      'href',
      '/me/bookings?status=CONFIRMED',
    );
  });

  it('filters by state through the address', async () => {
    new FakeApi()
      .on('POST /auth/refresh', sessionReply(CUSTOMER))
      .on('GET /me/bookings', pageOf([booking()]));
    await renderSettled(<MyBookingsView />);
    await screen.findByTestId('my-bookings');
    fireEvent.change(screen.getByLabelText('Trạng thái'), { target: { value: 'CANCELLED' } });
    expect(navigation.push).toHaveBeenCalledWith('/me/bookings?status=CANCELLED');
  });

  it('reads and writes the list address, ignoring unknown values', () => {
    expect(readMyBookingsParams(new URLSearchParams('page=3&status=PAID'))).toEqual({
      page: 3,
      status: undefined,
    });
    expect(readMyBookingsParams(new URLSearchParams('page=-1&status=EXPIRED'))).toEqual({
      page: 1,
      status: 'EXPIRED',
    });
    expect(myBookingsHref({ page: 2, status: 'EXPIRED' })).toBe(
      '/me/bookings?status=EXPIRED&page=2',
    );
    expect(myBookingsHref({ page: 1 })).toBe('/me/bookings');
  });
});
