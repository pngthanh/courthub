import { fireEvent, screen } from '@testing-library/react';
import { resetSessionStore } from '@/lib/auth/session-store';
import { CUSTOMER, FakeApi, sessionReply } from '@/test-support/fake-api';
import { booking } from '@/test-support/m6-fixtures';
import { navigation } from '@/test-support/next-navigation';
import { renderSettled } from '@/test-support/render';
import { MyBookingsView, myBookingsHref, readMyBookingsParams } from './my-bookings-view';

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
    // An ended hold reads as ended even before the job marks it EXPIRED.
    expect(list).toHaveTextContent('Hết thời gian giữ chỗ');
    expect(screen.getByRole('link', { name: /CH7K3M9Q2X/ })).toHaveAttribute(
      'href',
      '/me/bookings/9c9c9c9c-9c9c-4c9c-8c9c-9c9c9c9c9c9c',
    );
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
