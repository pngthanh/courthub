import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { resetSessionStore } from '@/lib/auth/session-store';
import { clickButton, typeInto } from '@/test-support/dom';
import { ADMIN, apiError, FakeApi, sessionReply, STAFF } from '@/test-support/fake-api';
import { COURT, HOURS, INACTIVE_COURT, MAINTENANCE, page } from '@/test-support/m5-fixtures';
import { navigation } from '@/test-support/next-navigation';
import { refreshInBackground, renderSettled } from '@/test-support/render';
import { MaintenanceView } from './maintenance-view';

jest.mock('next/navigation', () => jest.requireActual('../../test-support/next-navigation').mock);

function api(user: object = ADMIN, items: object[] = [MAINTENANCE]): FakeApi {
  return new FakeApi()
    .on('POST /auth/refresh', sessionReply(user))
    .on('GET /admin/courts', page([COURT, INACTIVE_COURT]))
    .on('GET /pricing/hours', { status: 200, body: HOURS })
    .on('GET /admin/maintenances', page(items));
}

function select(label: string, value: string): void {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

async function fillWindow(): Promise<void> {
  await screen.findAllByRole('option', { name: 'S01 · Sân 1' });
  select('Sân', COURT.id);
  select('Ngày bắt đầu', '2027-01-06');
  select('Giờ bắt đầu', '1320');
  select('Ngày kết thúc', '2027-01-07');
  select('Giờ kết thúc', '360');
  typeInto('Lý do', '  Sơn   lại sàn ');
}

describe('MaintenanceView', () => {
  beforeEach(() => {
    resetSessionStore();
    navigation.reset('/admin/maintenance');
  });

  it('lists windows with court, time, reason, state and author', async () => {
    api();
    await renderSettled(<MaintenanceView />);
    const table = await screen.findByRole('table', { name: 'Lịch bảo trì' });
    expect(table).toHaveTextContent('S01');
    expect(table).toHaveTextContent('06/01/2027, 08:00–10:00');
    expect(table).toHaveTextContent('Thay lưới');
    expect(table).toHaveTextContent('Sắp diễn ra');
    expect(table).toHaveTextContent('Trần Quản Trị');
    expect(
      within(screen.getByLabelText('Lọc theo sân')).getByRole('option', {
        name: 'S02 · Sân 2 (ngừng hoạt động)',
      }),
    ).toBeInTheDocument();
  });

  it('schedules a window across midnight in Vietnam time, by the session author', async () => {
    const fake = api().on('POST /admin/maintenances', {
      status: 201,
      body: {
        ...MAINTENANCE,
        startAt: '2027-01-06T15:00:00.000Z',
        endAt: '2027-01-06T23:00:00.000Z',
      },
    });
    await renderSettled(<MaintenanceView />);
    await fillWindow();
    clickButton('Lên lịch bảo trì');
    expect(
      await screen.findByText('Đã lên lịch bảo trì S01 22:00 06/01/2027 – 06:00 07/01/2027.'),
    ).toBeInTheDocument();
    expect(fake.callsTo('POST /admin/maintenances')[0]?.body).toEqual({
      courtId: COURT.id,
      startAt: '2027-01-06T22:00:00+07:00',
      endAt: '2027-01-07T06:00:00+07:00',
      reason: 'Sơn lại sàn',
    });
  });

  it('checks the order of the times before sending', async () => {
    const fake = api();
    await renderSettled(<MaintenanceView />);
    await fillWindow();
    select('Ngày kết thúc', '2027-01-06');
    select('Giờ kết thúc', '1320');
    clickButton('Lên lịch bảo trì');
    expect(await screen.findByText('Giờ kết thúc phải sau giờ bắt đầu.')).toBeInTheDocument();
    expect(fake.callsTo('POST /admin/maintenances')).toHaveLength(0);
  });

  it('shows the window it overlaps', async () => {
    api().on(
      'POST /admin/maintenances',
      apiError(409, 'MAINTENANCE_OVERLAP', {
        maintenances: [
          { id: 'm1', startAt: '2027-01-06T14:00:00.000Z', endAt: '2027-01-06T16:00:00.000Z' },
        ],
      }),
    );
    await renderSettled(<MaintenanceView />);
    await fillWindow();
    clickButton('Lên lịch bảo trì');
    const refusal = await screen.findByTestId('maintenance-overlap');
    expect(refusal).toHaveTextContent('06/01/2027, 21:00–23:00');
  });

  it('shows the bookings it collides with', async () => {
    api().on(
      'POST /admin/maintenances',
      apiError(409, 'MAINTENANCE_BOOKING_CONFLICT', {
        total: 1,
        bookings: [
          {
            id: 'b1',
            code: 'CH-0002',
            courtName: 'Sân 1',
            startAt: '2027-01-06T15:00:00.000Z',
            endAt: '2027-01-06T16:00:00.000Z',
            status: 'PENDING_DEPOSIT',
          },
        ],
      }),
    );
    await renderSettled(<MaintenanceView />);
    await fillWindow();
    clickButton('Lên lịch bảo trì');
    const refusal = await screen.findByTestId('maintenance-booking-conflict');
    expect(refusal).toHaveTextContent('CH-0002');
    expect(refusal).toHaveTextContent('Chờ đặt cọc');
  });

  it('says when the window starts in the past', async () => {
    api().on(
      'POST /admin/maintenances',
      apiError(422, 'MAINTENANCE_IN_PAST', { earliestStartAt: '2027-01-06T15:30:00.000Z' }),
    );
    await renderSettled(<MaintenanceView />);
    await fillWindow();
    clickButton('Lên lịch bảo trì');
    expect(await screen.findByText(/sớm nhất lúc này là 22:30 06\/01\/2027/)).toBeInTheDocument();
  });

  it('cancels a window after a confirmation and keeps it in the list', async () => {
    const fake = api().on(`POST /admin/maintenances/${MAINTENANCE.id}/cancel`, {
      status: 200,
      body: { ...MAINTENANCE, state: 'CANCELLED', cancelledAt: '2027-01-05T02:00:00.000Z' },
    });
    await renderSettled(<MaintenanceView />);
    const table = await screen.findByRole('table', { name: 'Lịch bảo trì' });
    const listReads = () =>
      fake.calls.filter((call) => call.path.startsWith('/admin/maintenances?')).length;
    const readsBefore = listReads();
    fireEvent.click(within(table).getByRole('button', { name: /Hủy bảo trì S01/ }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Hủy khung bảo trì này?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hủy bảo trì' }));
    expect(
      await screen.findByText('Đã hủy bảo trì S01 06/01/2027, 08:00–10:00.'),
    ).toBeInTheDocument();
    expect(fake.callsTo(`POST /admin/maintenances/${MAINTENANCE.id}/cancel`)).toHaveLength(1);
    // The list is read again, so the window now shows as cancelled.
    await waitFor(() => {
      expect(listReads()).toBeGreaterThan(readsBefore);
    });
  });

  it('keeps the filters in the address', async () => {
    navigation.reset('/admin/maintenance', `courtId=${COURT.id}&date=2027-01-06&state=CANCELLED`);
    const fake = api(ADMIN, []);
    await renderSettled(<MaintenanceView />);
    expect(
      await screen.findByText('Không có lịch bảo trì nào khớp với bộ lọc.'),
    ).toBeInTheDocument();
    expect(
      fake.calls.some(
        (call) =>
          call.path ===
          `/admin/maintenances?courtId=${COURT.id}&date=2027-01-06&state=CANCELLED&page=1&pageSize=20`,
      ),
    ).toBe(true);
    select('Lọc theo trạng thái', 'SCHEDULED');
    expect(navigation.push).toHaveBeenLastCalledWith(
      `/admin/maintenance?courtId=${COURT.id}&date=2027-01-06&state=SCHEDULED`,
    );
  });

  it('shows staff the windows without the form or cancel buttons', async () => {
    api(STAFF);
    await renderSettled(<MaintenanceView />);
    await screen.findByRole('table', { name: 'Lịch bảo trì' });
    expect(screen.queryByRole('button', { name: 'Lên lịch bảo trì' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Hủy bảo trì/ })).not.toBeInTheDocument();
  });

  it('filters by date once the year is complete, not at every digit', async () => {
    api();
    await renderSettled(<MaintenanceView />);
    await screen.findByRole('table', { name: 'Lịch bảo trì' });
    const field = screen.getByLabelText('Lọc theo ngày');
    // What the browser reports while 2027 is typed after the day and the month.
    for (const value of ['0002-01-06', '0020-01-06', '0202-01-06']) {
      fireEvent.change(field, { target: { value } });
      expect(field).toHaveValue(value);
    }
    expect(navigation.push).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: '2027-01-06' } });
    expect(navigation.push.mock.calls).toEqual([['/admin/maintenance?date=2027-01-06']]);
  });

  it('shows the applied date again when an unfinished one is left', async () => {
    navigation.reset('/admin/maintenance', 'date=2027-01-06');
    api();
    await renderSettled(<MaintenanceView />);
    const field = await screen.findByLabelText('Lọc theo ngày');
    fireEvent.change(field, { target: { value: '0002-01-06' } });
    fireEvent.blur(field);
    expect(field).toHaveValue('2027-01-06');
    expect(navigation.push).not.toHaveBeenCalled();
  });

  it('says when a page is beyond the last one and leads back to the last one', async () => {
    navigation.reset('/admin/maintenance', 'page=5');
    api().on('GET /admin/maintenances', page([], { page: 5, totalItems: 25, totalPages: 2 }));
    await renderSettled(<MaintenanceView />);
    expect(await screen.findByText('Trang này không có lịch bảo trì nào.')).toBeInTheDocument();
    expect(screen.queryByText('Chưa có lịch bảo trì nào.')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Trang trước' })).toHaveAttribute(
      'href',
      '/admin/maintenance?page=2',
    );
  });

  it('keeps the form being filled in when a background refresh fails', async () => {
    const fake = api();
    const { queryClient } = await renderSettled(<MaintenanceView />);
    await fillWindow();
    fake
      .on('GET /admin/courts', apiError(500, 'INTERNAL_ERROR'))
      .on('GET /pricing/hours', apiError(500, 'INTERNAL_ERROR'));
    await refreshInBackground(queryClient);
    expect(screen.getByLabelText('Lý do')).toHaveValue('  Sơn   lại sàn ');
    expect(screen.getByLabelText('Sân')).toHaveValue(COURT.id);
  });
});
