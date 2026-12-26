import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { resetSessionStore } from '@/lib/auth/session-store';
import { clickButton, typeInto } from '@/test-support/dom';
import { ADMIN, apiError, FakeApi, sessionReply } from '@/test-support/fake-api';
import { HOURS } from '@/test-support/m5-fixtures';
import { navigation } from '@/test-support/next-navigation';
import { refreshInBackground, renderSettled } from '@/test-support/render';
import { HolidaysView } from './holidays-view';

jest.mock('next/navigation', () => jest.requireActual('../../test-support/next-navigation').mock);

const YEAR_2027 = {
  year: 2027,
  items: [
    { date: '2027-01-01', name: 'Tết Dương lịch' },
    { date: '2027-05-01', name: 'Quốc tế Lao động' },
  ],
};

function api(): FakeApi {
  return new FakeApi()
    .on('POST /auth/refresh', sessionReply(ADMIN))
    .on('GET /pricing/hours', { status: 200, body: HOURS })
    .on('GET /admin/holidays', { status: 200, body: YEAR_2027 });
}

describe('HolidaysView', () => {
  beforeEach(() => {
    resetSessionStore();
    navigation.reset('/admin/holidays');
  });

  it('lists the holidays of the current year with their weekday', async () => {
    api();
    await renderSettled(<HolidaysView />);
    const list = await screen.findByRole('list', { name: 'Ngày lễ năm 2027' });
    expect(list).toHaveTextContent('01/05/2027');
    expect(list).toHaveTextContent('Thứ bảy');
    expect(list).toHaveTextContent('Quốc tế Lao động');
  });

  it('adds a holiday with a trimmed name', async () => {
    const fake = api().on('POST /admin/holidays', {
      status: 201,
      body: { date: '2027-09-02', name: 'Quốc khánh' },
    });
    await renderSettled(<HolidaysView />);
    await screen.findByRole('list', { name: 'Ngày lễ năm 2027' });
    typeInto('Ngày', '2027-09-02');
    typeInto('Tên ngày lễ', '  Quốc   khánh ');
    clickButton('Thêm ngày lễ');
    expect(await screen.findByText('Đã thêm ngày lễ 02/09/2027: Quốc khánh.')).toBeInTheDocument();
    expect(fake.callsTo('POST /admin/holidays')[0]?.body).toEqual({
      date: '2027-09-02',
      name: 'Quốc khánh',
    });
  });

  it('shows a duplicate date under the date field', async () => {
    api().on('POST /admin/holidays', apiError(409, 'HOLIDAY_EXISTS'));
    await renderSettled(<HolidaysView />);
    await screen.findByRole('list', { name: 'Ngày lễ năm 2027' });
    typeInto('Ngày', '2027-01-01');
    typeInto('Tên ngày lễ', 'Trùng');
    clickButton('Thêm ngày lễ');
    expect(await screen.findByText('Ngày này đã có trong danh sách ngày lễ.')).toBeInTheDocument();
  });

  it('renames a holiday in place', async () => {
    const fake = api().on('PATCH /admin/holidays/2027-05-01', {
      status: 200,
      body: { date: '2027-05-01', name: 'Ngày Quốc tế Lao động' },
    });
    await renderSettled(<HolidaysView />);
    await screen.findByRole('list', { name: 'Ngày lễ năm 2027' });
    clickButton('Đổi tên 01/05/2027');
    typeInto('Tên mới cho ngày 01/05/2027', 'Ngày Quốc tế Lao động');
    clickButton('Lưu tên');
    expect(await screen.findByText('Đã đổi tên ngày lễ 01/05/2027.')).toBeInTheDocument();
    expect(fake.callsTo('PATCH /admin/holidays/2027-05-01')[0]?.body).toEqual({
      name: 'Ngày Quốc tế Lao động',
    });
  });

  it('deletes a holiday after a confirmation', async () => {
    const fake = api().on('DELETE /admin/holidays/2027-01-01', { status: 204 });
    await renderSettled(<HolidaysView />);
    await screen.findByRole('list', { name: 'Ngày lễ năm 2027' });
    clickButton('Xóa 01/01/2027');
    const dialog = await screen.findByRole('alertdialog', { name: 'Xóa ngày lễ 01/01/2027?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xóa ngày lễ' }));
    expect(await screen.findByText('Đã xóa ngày lễ 01/01/2027.')).toBeInTheDocument();
    expect(fake.callsTo('DELETE /admin/holidays/2027-01-01')).toHaveLength(1);
  });

  it('keeps the year in the address', async () => {
    navigation.reset('/admin/holidays', 'year=2028');
    const fake = api().on('GET /admin/holidays?year=2028', {
      status: 200,
      body: { year: 2028, items: [] },
    });
    await renderSettled(<HolidaysView />);
    expect(await screen.findByText('Năm 2028 chưa có ngày lễ nào.')).toBeInTheDocument();
    expect(fake.callsTo('GET /admin/holidays?year=2028')).toHaveLength(1);
    await waitFor(() => {
      expect(screen.getByLabelText('Năm')).toHaveValue('2028');
    });
    fireEvent.change(screen.getByLabelText('Năm'), { target: { value: '2027' } });
    expect(navigation.push).toHaveBeenLastCalledWith('/admin/holidays?year=2027');
  });

  it('refuses a date outside the years the API accepts', async () => {
    const fake = api();
    await renderSettled(<HolidaysView />);
    await screen.findByRole('list', { name: 'Ngày lễ năm 2027' });
    typeInto('Ngày', '1999-12-31');
    typeInto('Tên ngày lễ', 'Giao thừa');
    clickButton('Thêm ngày lễ');
    expect(
      await screen.findByText('Vui lòng chọn ngày hợp lệ, từ năm 2000 đến 2099.'),
    ).toBeInTheDocument();
    expect(fake.callsTo('POST /admin/holidays')).toHaveLength(0);
  });

  it('keeps the name being typed when a background refresh fails', async () => {
    const fake = api();
    const { queryClient } = await renderSettled(<HolidaysView />);
    await screen.findByRole('list', { name: 'Ngày lễ năm 2027' });
    clickButton('Đổi tên 01/01/2027');
    typeInto('Tên mới cho ngày 01/01/2027', 'Đang gõ');
    fake.on('GET /admin/holidays', apiError(500, 'INTERNAL_ERROR'));
    await refreshInBackground(queryClient);
    expect(screen.getByLabelText('Tên mới cho ngày 01/01/2027')).toHaveValue('Đang gõ');
  });
});
