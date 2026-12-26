import { fireEvent, screen } from '@testing-library/react';
import { resetSessionStore } from '@/lib/auth/session-store';
import { clickButton, typeInto } from '@/test-support/dom';
import { ADMIN, apiError, FakeApi, sessionReply, STAFF } from '@/test-support/fake-api';
import { COURT, INACTIVE_COURT, page } from '@/test-support/m5-fixtures';
import { navigation } from '@/test-support/next-navigation';
import { renderSettled } from '@/test-support/render';
import { CourtListView } from './court-list-view';

jest.mock('next/navigation', () => jest.requireActual('../../test-support/next-navigation').mock);

describe('CourtListView', () => {
  beforeEach(() => {
    resetSessionStore();
    navigation.reset('/admin/courts');
  });

  it('lists courts in a table and as cards, with a link to add one for admins', async () => {
    const fake = new FakeApi()
      .on('POST /auth/refresh', sessionReply(ADMIN))
      .on('GET /admin/courts', page([COURT, INACTIVE_COURT]));
    await renderSettled(<CourtListView />);

    expect(await screen.findByText('Tìm thấy 2 sân.')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Danh sách sân' });
    expect(table).toHaveTextContent('S01');
    expect(table).toHaveTextContent('Đang hoạt động');
    expect(table).toHaveTextContent('Ngừng hoạt động');
    expect(screen.getByRole('list', { name: 'Danh sách sân' })).toHaveTextContent('Sân 2');
    expect(screen.getByRole('link', { name: 'Thêm sân' })).toHaveAttribute(
      'href',
      '/admin/courts/new',
    );
    expect(fake.calls.find((call) => call.path.startsWith('/admin/courts'))?.path).toBe(
      '/admin/courts?page=1&pageSize=20',
    );
  });

  it('shows staff the list without the add button', async () => {
    new FakeApi()
      .on('POST /auth/refresh', sessionReply(STAFF))
      .on('GET /admin/courts', page([COURT]));
    await renderSettled(<CourtListView />);
    await screen.findByText('Tìm thấy 1 sân.');
    expect(screen.queryByRole('link', { name: 'Thêm sân' })).not.toBeInTheDocument();
    expect(screen.getByText(/chỉ xem/)).toBeInTheDocument();
  });

  it('keeps the filters in the address and sends them to the API', async () => {
    navigation.reset('/admin/courts', 'q=s0&status=INACTIVE&page=2');
    const fake = new FakeApi()
      .on('POST /auth/refresh', sessionReply(ADMIN))
      .on('GET /admin/courts', page([], { page: 2, totalItems: 1, totalPages: 1 }));
    await renderSettled(<CourtListView />);
    await screen.findByText('Trang này không có sân nào.');
    expect(
      fake.calls.some(
        (call) => call.path === '/admin/courts?q=s0&status=INACTIVE&page=2&pageSize=20',
      ),
    ).toBe(true);

    typeInto('Tìm kiếm', 'Sân 1');
    clickButton('Tìm');
    expect(navigation.push).toHaveBeenLastCalledWith('/admin/courts?q=S%C3%A2n+1&status=INACTIVE');
    fireEvent.change(screen.getByLabelText('Trạng thái'), { target: { value: '' } });
    expect(navigation.push).toHaveBeenLastCalledWith('/admin/courts?q=S%C3%A2n+1');
  });

  it('explains a failure and offers to try again', async () => {
    new FakeApi()
      .on('POST /auth/refresh', sessionReply(ADMIN))
      .on('GET /admin/courts', apiError(503, 'SERVICE_UNAVAILABLE'));
    await renderSettled(<CourtListView />);
    expect(await screen.findByText('Chưa tải được danh sách sân')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thử lại' })).toBeInTheDocument();
  });
});
