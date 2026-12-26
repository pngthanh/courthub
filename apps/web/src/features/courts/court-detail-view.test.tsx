import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { resetSessionStore } from '@/lib/auth/session-store';
import { clickButton, typeInto } from '@/test-support/dom';
import { ADMIN, apiError, FakeApi, sessionReply, STAFF } from '@/test-support/fake-api';
import { COURT } from '@/test-support/m5-fixtures';
import { navigation } from '@/test-support/next-navigation';
import { refreshInBackground, renderSettled } from '@/test-support/render';
import { CourtDetailView } from './court-detail-view';

jest.mock('next/navigation', () => jest.requireActual('../../test-support/next-navigation').mock);

const PATH = `/admin/courts/${COURT.id}`;

function api(user: object = ADMIN): FakeApi {
  return new FakeApi()
    .on('POST /auth/refresh', sessionReply(user))
    .on(`GET ${PATH}`, { status: 200, body: COURT });
}

describe('CourtDetailView', () => {
  beforeEach(() => {
    resetSessionStore();
    navigation.reset(PATH);
  });

  it('saves only what changed, with the version the form was loaded from', async () => {
    const renamed = { ...COURT, name: 'Sân VIP', updatedAt: '2027-01-03T01:00:00.000Z' };
    let current: object = COURT;
    const fake = api()
      .on(`GET ${PATH}`, () => ({ status: 200, body: current }))
      .on(`PATCH ${PATH}`, () => {
        current = renamed;
        return { status: 200, body: renamed };
      });
    await renderSettled(<CourtDetailView id={COURT.id} />);
    await screen.findByLabelText('Tên sân');

    typeInto('Tên sân', '  Sân   VIP ');
    clickButton('Lưu thay đổi');
    expect(await screen.findByText('Đã lưu thông tin sân.')).toBeInTheDocument();
    expect(fake.callsTo(`PATCH ${PATH}`)[0]?.body).toEqual({
      name: 'Sân VIP',
      expectedUpdatedAt: COURT.updatedAt,
    });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Sân VIP');
  });

  it('clears the description with an empty field', async () => {
    const fake = api().on(`PATCH ${PATH}`, { status: 200, body: { ...COURT, description: null } });
    await renderSettled(<CourtDetailView id={COURT.id} />);
    await screen.findByLabelText('Mô tả (không bắt buộc)');
    typeInto('Mô tả (không bắt buộc)', '   ');
    clickButton('Lưu thay đổi');
    await screen.findByText('Đã lưu thông tin sân.');
    expect(fake.callsTo(`PATCH ${PATH}`)[0]?.body).toEqual({
      description: null,
      expectedUpdatedAt: COURT.updatedAt,
    });
  });

  it('never overwrites a newer save: asks to reload instead', async () => {
    api().on(`PATCH ${PATH}`, apiError(409, 'CONFLICT'));
    await renderSettled(<CourtDetailView id={COURT.id} />);
    await screen.findByLabelText('Tên sân');
    typeInto('Thứ tự hiển thị', '7');
    clickButton('Lưu thay đổi');
    expect(await screen.findByText('Sân vừa được người khác cập nhật')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tải thông tin mới nhất' })).toBeInTheDocument();
  });

  it('lists the bookings that keep a court from being deactivated', async () => {
    const fake = api().on(
      `PATCH ${PATH}/status`,
      apiError(409, 'COURT_HAS_BOOKINGS', {
        total: 3,
        bookings: [
          {
            id: 'b1',
            code: 'CH-0001',
            courtName: 'Sân 1',
            startAt: '2027-01-06T08:30:00.000Z',
            endAt: '2027-01-06T09:30:00.000Z',
            status: 'CONFIRMED',
          },
        ],
      }),
    );
    await renderSettled(<CourtDetailView id={COURT.id} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ngừng hoạt động' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Ngừng hoạt động Sân 1?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ngừng hoạt động' }));

    const refusal = await screen.findByTestId('court-has-bookings');
    expect(refusal).toHaveTextContent('CH-0001');
    expect(refusal).toHaveTextContent('06/01/2027, 15:30–16:30');
    expect(refusal).toHaveTextContent('Đã xác nhận');
    expect(refusal).toHaveTextContent('Và 2 lịch khác.');
    expect(fake.callsTo(`PATCH ${PATH}/status`)[0]?.body).toEqual({ status: 'INACTIVE' });
  });

  it('reactivates an inactive court after a confirmation', async () => {
    new FakeApi()
      .on('POST /auth/refresh', sessionReply(ADMIN))
      .on(`GET ${PATH}`, { status: 200, body: { ...COURT, status: 'INACTIVE' } })
      .on(`PATCH ${PATH}/status`, { status: 200, body: COURT });
    await renderSettled(<CourtDetailView id={COURT.id} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Hoạt động trở lại' }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Hoạt động trở lại' }));
    expect(await screen.findByText('Sân đã hoạt động trở lại.')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
  });

  it('shows staff the court without the forms', async () => {
    api(STAFF);
    await renderSettled(<CourtDetailView id={COURT.id} />);
    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Sân 1');
    expect(screen.queryByLabelText('Tên sân')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ngừng hoạt động' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Lịch bảo trì của sân' })).toHaveAttribute(
      'href',
      `/admin/maintenance?courtId=${COURT.id}`,
    );
  });

  it('says when the court does not exist', async () => {
    new FakeApi()
      .on('POST /auth/refresh', sessionReply(ADMIN))
      .on(`GET ${PATH}`, apiError(404, 'NOT_FOUND'));
    await renderSettled(<CourtDetailView id={COURT.id} />);
    expect(await screen.findByText('Không tìm thấy sân')).toBeInTheDocument();
  });

  describe('when the court is read again while the Admin types', () => {
    const NEWER = { ...COURT, sortOrder: 9, updatedAt: '2027-01-03T01:00:00.000Z' };
    const nameField = () => screen.getByLabelText('Tên sân');

    it('keeps what was typed if the refresh fails', async () => {
      const fake = api();
      const { queryClient } = await renderSettled(<CourtDetailView id={COURT.id} />);
      await screen.findByLabelText('Tên sân');
      typeInto('Tên sân', 'Đang gõ');
      fake.on(`GET ${PATH}`, apiError(500, 'INTERNAL_ERROR'));
      await refreshInBackground(queryClient);
      expect(nameField()).toHaveValue('Đang gõ');
    });

    it("keeps what was typed, tells about a colleague's save and never overwrites it", async () => {
      const fake = api().on(`PATCH ${PATH}`, apiError(409, 'CONFLICT'));
      const { queryClient } = await renderSettled(<CourtDetailView id={COURT.id} />);
      await screen.findByLabelText('Tên sân');
      typeInto('Tên sân', 'Đang gõ');
      fake.on(`GET ${PATH}`, { status: 200, body: NEWER });
      await refreshInBackground(queryClient);
      expect(nameField()).toHaveValue('Đang gõ');
      expect(screen.getByText('Sân vừa được người khác cập nhật')).toBeInTheDocument();

      clickButton('Lưu thay đổi');
      await waitFor(() => {
        expect(fake.callsTo(`PATCH ${PATH}`)).toHaveLength(1);
      });
      expect(fake.callsTo(`PATCH ${PATH}`)[0]?.body).toEqual({
        name: 'Đang gõ',
        expectedUpdatedAt: COURT.updatedAt,
      });

      clickButton('Tải thông tin mới nhất');
      await waitFor(() => {
        expect(nameField()).toHaveValue(COURT.name);
      });
      expect(screen.getByLabelText('Thứ tự hiển thị')).toHaveValue('9');
      expect(screen.queryByText('Sân vừa được người khác cập nhật')).not.toBeInTheDocument();
    });

    it('shows the newer version at once when nothing was typed', async () => {
      const fake = api();
      const { queryClient } = await renderSettled(<CourtDetailView id={COURT.id} />);
      await screen.findByLabelText('Tên sân');
      fake.on(`GET ${PATH}`, { status: 200, body: NEWER });
      await refreshInBackground(queryClient);
      expect(screen.getByLabelText('Thứ tự hiển thị')).toHaveValue('9');
      expect(screen.queryByText('Sân vừa được người khác cập nhật')).not.toBeInTheDocument();
    });

    it('stays savable after a change of status only', async () => {
      const inactive = {
        ...COURT,
        status: 'INACTIVE',
        updatedAt: '2027-01-03T01:00:00.000Z',
      };
      const fake = api().on(`PATCH ${PATH}`, { status: 200, body: { ...inactive, name: 'Mới' } });
      const { queryClient } = await renderSettled(<CourtDetailView id={COURT.id} />);
      await screen.findByLabelText('Tên sân');
      typeInto('Tên sân', 'Mới');
      fake.on(`GET ${PATH}`, { status: 200, body: inactive });
      await refreshInBackground(queryClient);
      expect(nameField()).toHaveValue('Mới');
      expect(screen.queryByText('Sân vừa được người khác cập nhật')).not.toBeInTheDocument();
      clickButton('Lưu thay đổi');
      await waitFor(() => {
        expect(fake.callsTo(`PATCH ${PATH}`)[0]?.body).toEqual({
          name: 'Mới',
          expectedUpdatedAt: inactive.updatedAt,
        });
      });
    });

    it('keeps the values and the warning when the newest version cannot be loaded', async () => {
      const fake = api().on(`PATCH ${PATH}`, apiError(409, 'CONFLICT'));
      await renderSettled(<CourtDetailView id={COURT.id} />);
      await screen.findByLabelText('Tên sân');
      typeInto('Tên sân', 'Đang gõ');
      clickButton('Lưu thay đổi');
      await screen.findByText('Sân vừa được người khác cập nhật');
      fake.on(`GET ${PATH}`, apiError(500, 'INTERNAL_ERROR'));
      clickButton('Tải thông tin mới nhất');
      expect(
        await screen.findByText('Chưa tải được thông tin mới nhất. Vui lòng thử lại.'),
      ).toBeInTheDocument();
      expect(nameField()).toHaveValue('Đang gõ');
      expect(screen.getByText('Sân vừa được người khác cập nhật')).toBeInTheDocument();
    });
  });
});
