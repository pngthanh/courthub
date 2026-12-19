import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { resetSessionStore } from '@/lib/auth/session-store';
import { clickButton, typeInto } from '@/test-support/dom';
import { ADMIN, apiError, FakeApi, sessionReply } from '@/test-support/fake-api';
import { renderSettled } from '@/test-support/render';
import { SettingsView } from './settings-view';

const SETTINGS = {
  name: 'CourtHub',
  address: 'Cần Thơ',
  phone: '0292 3888 999',
  timezone: 'Asia/Ho_Chi_Minh',
  openMinute: 300,
  closeMinute: 1380,
  minDurationMinutes: 60,
  maxDurationMinutes: 180,
  minLeadMinutes: 30,
  maxAdvanceDays: 14,
  maxPendingPerCustomer: 2,
  depositPercent: 30,
  holdMinutes: 10,
  cancelCutoffHours: 24,
  earlyCheckInMinutes: 15,
  noShowGraceMinutes: 15,
  updatedAt: '2027-01-05T10:00:00.000Z',
  updatedBy: { id: ADMIN.id, fullName: ADMIN.fullName },
};

function api(settings: object = SETTINGS): FakeApi {
  return new FakeApi()
    .on('POST /auth/refresh', sessionReply(ADMIN))
    .on('GET /admin/settings', { status: 200, body: settings });
}

async function loaded(): Promise<void> {
  await screen.findByLabelText('Tên cơ sở');
}

describe('SettingsView', () => {
  beforeEach(() => {
    resetSessionStore();
  });

  it('shows the settings, who saved them last and the fixed time zone', async () => {
    api();
    await renderSettled(<SettingsView />);
    await loaded();
    expect(screen.getByLabelText('Tên cơ sở')).toHaveValue('CourtHub');
    expect(screen.getByLabelText('Giờ mở cửa')).toHaveValue('300');
    expect(screen.getByLabelText('Giờ đóng cửa')).toHaveValue('1380');
    expect(
      screen.getByText(/Cập nhật lần cuối lúc 17:00 05\/01\/2027 bởi Trần Quản Trị\./),
    ).toBeInTheDocument();
    expect(screen.getByText(/Asia\/Ho_Chi_Minh/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Lưu cấu hình' })).toBeDisabled();
  });

  it('saves only the changed fields with the version it was loaded from', async () => {
    const fake = api().on('PATCH /admin/settings', {
      status: 200,
      body: { ...SETTINGS, holdMinutes: 15, updatedAt: '2027-01-05T10:05:00.000Z' },
    });
    await renderSettled(<SettingsView />);
    await loaded();
    typeInto('Thời gian giữ chỗ chờ cọc (phút)', '15');
    clickButton('Lưu cấu hình');
    const saved = await screen.findByText('Đã lưu cấu hình cơ sở.');
    // The result sits above the long form: focus (and the view) moves there.
    await waitFor(() => {
      expect(saved.closest('[tabindex="-1"]')).toHaveFocus();
    });
    expect(fake.callsTo('PATCH /admin/settings')[0]?.body).toEqual({
      holdMinutes: 15,
      expectedUpdatedAt: '2027-01-05T10:00:00.000Z',
    });
    expect(screen.getByRole('button', { name: 'Lưu cấu hình' })).toBeDisabled();
  });

  it('asks before changing the opening hours', async () => {
    const fake = api().on('PATCH /admin/settings', {
      status: 200,
      body: { ...SETTINGS, closeMinute: 1440, updatedAt: '2027-01-05T10:05:00.000Z' },
    });
    await renderSettled(<SettingsView />);
    await loaded();
    fireEvent.change(screen.getByLabelText('Giờ đóng cửa'), { target: { value: '1440' } });
    clickButton('Lưu cấu hình');
    const dialog = await screen.findByRole('alertdialog', {
      name: 'Đổi giờ mở cửa thành 05:00–24:00?',
    });
    expect(fake.callsTo('PATCH /admin/settings')).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Lưu giờ mới' }));
    expect(await screen.findByText('Đã lưu cấu hình cơ sở.')).toBeInTheDocument();
    expect(fake.callsTo('PATCH /admin/settings')[0]?.body).toEqual({
      closeMinute: 1440,
      expectedUpdatedAt: SETTINGS.updatedAt,
    });
  });

  it('lists the bookings that block narrower hours', async () => {
    api().on(
      'PATCH /admin/settings',
      apiError(409, 'OPENING_HOURS_CONFLICT', {
        total: 3,
        bookings: [
          {
            id: 'b1',
            code: 'CH7K2M9P4Q',
            courtName: 'Sân 1',
            startAt: '2027-01-10T15:00:00.000Z',
            endAt: '2027-01-10T16:30:00.000Z',
            status: 'CONFIRMED',
          },
        ],
      }),
    );
    await renderSettled(<SettingsView />);
    await loaded();
    fireEvent.change(screen.getByLabelText('Giờ đóng cửa'), { target: { value: '1320' } });
    clickButton('Lưu cấu hình');
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Lưu giờ mới' }),
    );
    const conflict = await screen.findByTestId('opening-hours-conflict');
    expect(conflict).toHaveTextContent('3 lịch đặt sắp tới sẽ nằm ngoài giờ mở cửa mới');
    expect(conflict).toHaveTextContent('CH7K2M9P4Q');
    expect(conflict).toHaveTextContent('Sân 1 · 10/01/2027, 22:00–23:30');
    expect(conflict).toHaveTextContent('Đã xác nhận');
    expect(conflict).toHaveTextContent('Và 2 lịch khác.');
    await waitFor(() => {
      expect(conflict.parentElement).toHaveFocus();
    });
    // The form keeps the admin's input so it can be saved once the bookings are moved.
    expect(screen.getByLabelText('Giờ đóng cửa')).toHaveValue('1320');
  });

  it('names the day types the price table does not cover', async () => {
    api().on(
      'PATCH /admin/settings',
      apiError(422, 'PRICE_TABLE_INCOMPLETE', {
        dayTypes: ['WEEKEND', 'HOLIDAY'],
        openingHours: '04:00-23:00',
      }),
    );
    await renderSettled(<SettingsView />);
    await loaded();
    fireEvent.change(screen.getByLabelText('Giờ mở cửa'), { target: { value: '240' } });
    clickButton('Lưu cấu hình');
    fireEvent.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Lưu giờ mới' }),
    );
    expect(
      await screen.findByText(/Bảng giá của Cuối tuần, Ngày lễ chưa có giá/),
    ).toBeInTheDocument();
  });

  it('refuses to overwrite a newer save and reloads on request', async () => {
    let version = SETTINGS;
    const fake = new FakeApi()
      .on('POST /auth/refresh', sessionReply(ADMIN))
      .on('GET /admin/settings', () => ({ status: 200, body: version }))
      .on(
        'PATCH /admin/settings',
        apiError(409, 'CONFLICT', { updatedAt: '2027-01-05T10:07:00.000Z' }),
      );
    await renderSettled(<SettingsView />);
    await loaded();
    typeInto('Tỷ lệ đặt cọc (%)', '40');
    clickButton('Lưu cấu hình');
    expect(await screen.findByText('Cấu hình vừa được người khác lưu')).toBeInTheDocument();

    version = { ...SETTINGS, depositPercent: 50, updatedAt: '2027-01-05T10:07:00.000Z' };
    clickButton('Tải cấu hình mới nhất');
    await waitFor(() => {
      expect(screen.getByLabelText('Tỷ lệ đặt cọc (%)')).toHaveValue('50');
    });
    expect(fake.callsTo('GET /admin/settings').length).toBeGreaterThanOrEqual(2);
  });

  it('checks related fields in the browser before sending', async () => {
    const fake = api();
    await renderSettled(<SettingsView />);
    await loaded();
    fireEvent.change(screen.getByLabelText('Thời lượng tối thiểu'), { target: { value: '240' } });
    clickButton('Lưu cấu hình');
    expect(
      await screen.findByText('Thời lượng tối đa không được nhỏ hơn thời lượng tối thiểu.'),
    ).toBeInTheDocument();
    expect(fake.callsTo('PATCH /admin/settings')).toHaveLength(0);
  });

  it('explains a database without settings', async () => {
    new FakeApi()
      .on('POST /auth/refresh', sessionReply(ADMIN))
      .on('GET /admin/settings', apiError(404, 'NOT_FOUND'));
    await renderSettled(<SettingsView />);
    expect(await screen.findByText(/Hãy chạy lệnh seed/)).toBeInTheDocument();
  });
});
