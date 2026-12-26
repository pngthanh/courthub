import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { resetSessionStore } from '@/lib/auth/session-store';
import { ADMIN, apiError, deferredReply, FakeApi, sessionReply } from '@/test-support/fake-api';
import { priceTable, VERSION_A } from '@/test-support/m5-fixtures';
import { refreshInBackground, renderSettled } from '@/test-support/render';
import { PricesView } from './prices-view';

const NEW_VERSION = 'd'.repeat(64);

function editor(label: string): HTMLElement {
  return screen.getByRole('form', { name: `Bảng giá ${label}` });
}

function api(): FakeApi {
  return new FakeApi()
    .on('POST /auth/refresh', sessionReply(ADMIN))
    .on('GET /admin/price-rules', { status: 200, body: priceTable() });
}

async function loaded(): Promise<void> {
  await screen.findByRole('form', { name: 'Bảng giá Ngày thường' });
}

describe('PricesView', () => {
  beforeEach(() => {
    resetSessionStore();
  });

  it('shows each day type with its bands and the opening hours', async () => {
    api();
    await renderSettled(<PricesView />);
    await loaded();
    expect(screen.getByText('Giờ mở cửa: 05:00–23:00')).toBeInTheDocument();
    const weekday = editor('Ngày thường');
    expect(within(weekday).getByLabelText('Giá mỗi giờ, đồng (khung 1)')).toHaveValue('60.000');
    expect(within(weekday).getByLabelText('Đến (khung 2)')).toHaveValue('1440');
    expect(
      within(weekday).getByRole('button', { name: 'Lưu bảng giá Ngày thường' }),
    ).toBeDisabled();
  });

  it('points out a gap in the opening hours before saving', async () => {
    const fake = api();
    await renderSettled(<PricesView />);
    await loaded();
    const weekday = editor('Ngày thường');
    fireEvent.change(within(weekday).getByLabelText('Từ (khung 2)'), { target: { value: '1020' } });
    expect(within(weekday).getByTestId('price-gaps')).toHaveTextContent(
      'Chưa có giá trong giờ mở cửa: 16:00–17:00.',
    );
    expect(
      within(weekday).getByRole('button', { name: 'Lưu bảng giá Ngày thường' }),
    ).toBeDisabled();
    expect(fake.calls.filter((call) => call.method === 'PUT')).toHaveLength(0);
  });

  it('marks overlaps and bad prices on their rows', async () => {
    api();
    await renderSettled(<PricesView />);
    await loaded();
    const weekday = editor('Ngày thường');
    fireEvent.change(within(weekday).getByLabelText('Đến (khung 1)'), { target: { value: '990' } });
    fireEvent.change(within(weekday).getByLabelText('Giá mỗi giờ, đồng (khung 2)'), {
      target: { value: '100.500' },
    });
    expect(within(weekday).getByText('Trùng với khung 00:00–16:30.')).toBeInTheDocument();
    expect(within(weekday).getByText('Giá phải là bội số của 1.000 đ.')).toBeInTheDocument();
  });

  it('saves a valid list sorted, with the version it was loaded from', async () => {
    const saved = priceTable({
      weekday: {
        version: NEW_VERSION,
        bands: [
          { startMinute: 0, endMinute: 960, pricePerHour: 60_000 },
          { startMinute: 960, endMinute: 1080, pricePerHour: 100_000 },
          { startMinute: 1080, endMinute: 1440, pricePerHour: 120_000 },
        ],
      },
    });
    const fake = api().on('PUT /admin/price-rules/WEEKDAY', { status: 200, body: saved });
    await renderSettled(<PricesView />);
    await loaded();
    const weekday = editor('Ngày thường');
    fireEvent.change(within(weekday).getByLabelText('Đến (khung 2)'), {
      target: { value: '1080' },
    });
    fireEvent.click(within(weekday).getByRole('button', { name: 'Thêm khung giờ' }));
    fireEvent.change(within(weekday).getByLabelText('Đến (khung 3)'), {
      target: { value: '1440' },
    });
    fireEvent.change(within(weekday).getByLabelText('Giá mỗi giờ, đồng (khung 3)'), {
      target: { value: '120000' },
    });
    fireEvent.click(within(weekday).getByRole('button', { name: 'Lưu bảng giá Ngày thường' }));

    expect(await within(weekday).findByText('Đã lưu bảng giá Ngày thường.')).toBeInTheDocument();
    expect(fake.callsTo('PUT /admin/price-rules/WEEKDAY')[0]?.body).toEqual({
      expectedVersion: VERSION_A,
      bands: saved.dayTypes[0]?.bands,
    });
    expect(within(weekday).getByLabelText('Giá mỗi giờ, đồng (khung 3)')).toHaveValue('120.000');
  });

  it('refuses to overwrite a newer list and reloads only on request, keeping other drafts', async () => {
    const newer = priceTable({
      weekday: {
        version: NEW_VERSION,
        bands: [{ startMinute: 0, endMinute: 1440, pricePerHour: 80_000 }],
      },
    });
    let reads = 0;
    api()
      .on('GET /admin/price-rules', () => {
        reads += 1;
        return { status: 200, body: reads === 1 ? priceTable() : newer };
      })
      .on(
        'PUT /admin/price-rules/WEEKDAY',
        apiError(409, 'CONFLICT', { dayType: 'WEEKDAY', version: NEW_VERSION }),
      );
    await renderSettled(<PricesView />);
    await loaded();
    // An unsaved change in another day type.
    fireEvent.change(within(editor('Cuối tuần')).getByLabelText('Giá mỗi giờ, đồng (khung 1)'), {
      target: { value: '110.000' },
    });
    const weekday = editor('Ngày thường');
    fireEvent.change(within(weekday).getByLabelText('Giá mỗi giờ, đồng (khung 1)'), {
      target: { value: '70.000' },
    });
    fireEvent.click(within(weekday).getByRole('button', { name: 'Lưu bảng giá Ngày thường' }));
    expect(
      await within(weekday).findByText('Bảng giá Ngày thường vừa được người khác lưu'),
    ).toBeInTheDocument();
    // Nothing replaced the Admin's rows yet.
    expect(within(weekday).getByLabelText('Giá mỗi giờ, đồng (khung 1)')).toHaveValue('70.000');

    fireEvent.click(within(weekday).getByRole('button', { name: 'Tải bảng giá mới nhất' }));
    await waitFor(() => {
      expect(within(weekday).getByLabelText('Giá mỗi giờ, đồng (khung 1)')).toHaveValue('80.000');
    });
    expect(within(weekday).queryByLabelText('Giá mỗi giờ, đồng (khung 2)')).not.toBeInTheDocument();
    expect(within(editor('Cuối tuần')).getByLabelText('Giá mỗi giờ, đồng (khung 1)')).toHaveValue(
      '110.000',
    );
  });

  it('explains a list refused because the opening hours changed meanwhile', async () => {
    api().on(
      'PUT /admin/price-rules/HOLIDAY',
      apiError(422, 'PRICE_TABLE_INCOMPLETE', {
        dayTypes: ['HOLIDAY'],
        gaps: [{ startMinute: 1380, endMinute: 1440 }],
      }),
    );
    await renderSettled(<PricesView />);
    await loaded();
    const holiday = editor('Ngày lễ');
    fireEvent.change(within(holiday).getByLabelText('Đến (khung 1)'), {
      target: { value: '1380' },
    });
    fireEvent.click(within(holiday).getByRole('button', { name: 'Lưu bảng giá Ngày lễ' }));
    expect(await within(holiday).findByText(/chưa có giá cho: 23:00–24:00/)).toBeInTheDocument();
  });

  const FIRST_PRICE = 'Giá mỗi giờ, đồng (khung 1)';
  const editFirstPrice = (value: string) => {
    fireEvent.change(within(editor('Ngày thường')).getByLabelText(FIRST_PRICE), {
      target: { value },
    });
  };

  it('keeps the rows being edited when a background refresh fails', async () => {
    const fake = api();
    const { queryClient } = await renderSettled(<PricesView />);
    await loaded();
    editFirstPrice('75.000');
    fake.on('GET /admin/price-rules', apiError(500, 'INTERNAL_ERROR'));
    await refreshInBackground(queryClient);
    expect(within(editor('Ngày thường')).getByLabelText(FIRST_PRICE)).toHaveValue('75.000');
  });

  it('never shows the old prices again after a save', async () => {
    api().on('PUT /admin/price-rules/WEEKDAY', {
      status: 200,
      body: priceTable({
        weekday: {
          version: NEW_VERSION,
          bands: [
            { startMinute: 0, endMinute: 960, pricePerHour: 75_000 },
            { startMinute: 960, endMinute: 1440, pricePerHour: 100_000 },
          ],
        },
      }),
    });
    await renderSettled(<PricesView />);
    await loaded();
    editFirstPrice('75.000');
    const weekday = editor('Ngày thường');
    const shown = new Set<string>();
    const observer = new MutationObserver(() => {
      shown.add(within(weekday).getByLabelText<HTMLInputElement>(FIRST_PRICE).value);
    });
    observer.observe(weekday, { subtree: true, childList: true, attributes: true });
    const saveButton = within(weekday).getByRole('button', { name: 'Lưu bảng giá Ngày thường' });
    fireEvent.click(saveButton);
    await screen.findByText('Đã lưu bảng giá Ngày thường.');
    await waitFor(() => {
      expect(saveButton).toBeDisabled();
      expect(saveButton).toHaveTextContent('Lưu bảng giá Ngày thường');
    });
    observer.disconnect();
    expect([...shown]).toEqual(['75.000']);
  });

  it('ignores a background read that started before the save and answers after it', async () => {
    const saved = priceTable({
      weekday: {
        version: NEW_VERSION,
        bands: [
          { startMinute: 0, endMinute: 960, pricePerHour: 75_000 },
          { startMinute: 960, endMinute: 1440, pricePerHour: 100_000 },
        ],
      },
    });
    const fake = api().on('PUT /admin/price-rules/WEEKDAY', { status: 200, body: saved });
    const { queryClient } = await renderSettled(<PricesView />);
    await loaded();
    const late = deferredReply();
    fake.on('GET /admin/price-rules', () => late.promise);
    const refresh = queryClient.refetchQueries();
    editFirstPrice('75.000');
    fireEvent.click(
      within(editor('Ngày thường')).getByRole('button', { name: 'Lưu bảng giá Ngày thường' }),
    );
    await screen.findByText('Đã lưu bảng giá Ngày thường.');
    await act(async () => {
      late.resolve({ status: 200, body: priceTable() });
      await refresh;
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(within(editor('Ngày thường')).getByLabelText(FIRST_PRICE)).toHaveValue('75.000');
  });

  it('keeps the rows and the warning when the newest prices cannot be loaded', async () => {
    const fake = api().on('PUT /admin/price-rules/WEEKDAY', apiError(409, 'CONFLICT'));
    await renderSettled(<PricesView />);
    await loaded();
    editFirstPrice('75.000');
    const weekday = editor('Ngày thường');
    fireEvent.click(within(weekday).getByRole('button', { name: 'Lưu bảng giá Ngày thường' }));
    await within(weekday).findByText('Bảng giá Ngày thường vừa được người khác lưu');
    fake.on('GET /admin/price-rules', apiError(500, 'INTERNAL_ERROR'));
    fireEvent.click(within(weekday).getByRole('button', { name: 'Tải bảng giá mới nhất' }));
    expect(
      await within(weekday).findByText('Chưa tải được bảng giá mới nhất. Vui lòng thử lại.'),
    ).toBeInTheDocument();
    expect(within(weekday).getByLabelText(FIRST_PRICE)).toHaveValue('75.000');
    expect(
      within(weekday).getByText('Bảng giá Ngày thường vừa được người khác lưu'),
    ).toBeInTheDocument();
  });
});
