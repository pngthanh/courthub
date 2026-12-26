import { fireEvent, screen, waitFor } from '@testing-library/react';
import { resetSessionStore } from '@/lib/auth/session-store';
import { clickButton } from '@/test-support/dom';
import { apiError, CUSTOMER, deferredReply, FakeApi, sessionReply } from '@/test-support/fake-api';
import { HOURS, WEEKDAY_QUOTE } from '@/test-support/m5-fixtures';
import { refreshInBackground, renderSettled } from '@/test-support/render';
import { QuoteView } from './quote-view';

function api(): FakeApi {
  return new FakeApi()
    .on('POST /auth/refresh', sessionReply(CUSTOMER))
    .on('GET /pricing/hours', { status: 200, body: HOURS });
}

function choose(date: string, start: string, end: string): void {
  fireEvent.change(screen.getByLabelText('Ngày chơi'), { target: { value: date } });
  fireEvent.change(screen.getByLabelText('Giờ bắt đầu'), { target: { value: start } });
  fireEvent.change(screen.getByLabelText('Giờ kết thúc'), { target: { value: end } });
}

describe('QuoteView', () => {
  beforeEach(() => {
    resetSessionStore();
  });

  it('shows the day type, each band, total, deposit and remainder (acceptance case)', async () => {
    const fake = api().on('POST /pricing/quote', { status: 200, body: WEEKDAY_QUOTE });
    await renderSettled(<QuoteView />);
    await screen.findByLabelText('Ngày chơi');
    expect(screen.getByLabelText('Ngày chơi')).toHaveAttribute('min', '2027-01-05');
    expect(screen.getByLabelText('Ngày chơi')).toHaveAttribute('max', '2028-01-05');
    choose('2027-01-06', '930', '990');
    clickButton('Xem giá');

    const result = await screen.findByTestId('quote-result');
    expect(result).toHaveTextContent('Ngày thường');
    expect(result).toHaveTextContent('15:30–16:00');
    expect(result).toHaveTextContent('60.000 đ');
    expect(result).toHaveTextContent('30.000 đ');
    expect(result).toHaveTextContent('50.000 đ');
    expect(screen.getByTestId('quote-total')).toHaveTextContent('80.000 đ');
    expect(screen.getByTestId('quote-deposit')).toHaveTextContent('24.000 đ');
    expect(screen.getByTestId('quote-remaining')).toHaveTextContent('56.000 đ');
    expect(screen.getByText('Báo giá chỉ để tham khảo')).toBeInTheDocument();
    expect(fake.callsTo('POST /pricing/quote')[0]?.body).toEqual({
      date: '2027-01-06',
      startTime: '15:30',
      endTime: '16:30',
    });
  });

  it('offers only durations and hours the facility allows', async () => {
    api();
    await renderSettled(<QuoteView />);
    await screen.findByLabelText('Ngày chơi');
    const starts = Array.from(screen.getByLabelText<HTMLSelectElement>('Giờ bắt đầu').options).map(
      (option) => option.text,
    );
    expect(starts[1]).toBe('05:00');
    expect(starts.at(-1)).toBe('22:00');
    fireEvent.change(screen.getByLabelText('Giờ bắt đầu'), { target: { value: '1260' } });
    const ends = Array.from(screen.getByLabelText<HTMLSelectElement>('Giờ kết thúc').options).map(
      (option) => option.text,
    );
    expect(ends).toEqual(['Chọn giờ', '22:00', '22:30', '23:00']);
    expect(screen.getByLabelText('Giờ kết thúc')).toHaveValue('1320');
  });

  it('hides a price as soon as the choice changes', async () => {
    api().on('POST /pricing/quote', { status: 200, body: WEEKDAY_QUOTE });
    await renderSettled(<QuoteView />);
    await screen.findByLabelText('Ngày chơi');
    choose('2027-01-06', '930', '990');
    clickButton('Xem giá');
    await screen.findByTestId('quote-result');
    fireEvent.change(screen.getByLabelText('Ngày chơi'), { target: { value: '2027-01-09' } });
    expect(screen.queryByTestId('quote-result')).not.toBeInTheDocument();
    expect(screen.getByText(/Bấm “Xem giá” để tính giá cho lựa chọn mới/)).toBeInTheDocument();
  });

  it('never shows a late answer to an older request as the new price', async () => {
    const first = deferredReply();
    let calls = 0;
    api().on('POST /pricing/quote', () => {
      calls += 1;
      return calls === 1
        ? first.promise
        : {
            status: 200,
            body: {
              ...WEEKDAY_QUOTE,
              date: '2027-01-09',
              dayType: 'WEEKEND',
              totalAmount: 100_000,
              depositAmount: 30_000,
              remainingAmount: 70_000,
              segments: [],
            },
          };
    });
    await renderSettled(<QuoteView />);
    await screen.findByLabelText('Ngày chơi');
    choose('2027-01-06', '930', '990');
    clickButton('Xem giá');
    expect(screen.getByRole('button', { name: 'Đang tính giá…' })).toBeDisabled();
    // A new choice can be priced while the first answer is still on its way.
    fireEvent.change(screen.getByLabelText('Ngày chơi'), { target: { value: '2027-01-09' } });
    clickButton('Xem giá');
    expect(await screen.findByTestId('quote-total')).toHaveTextContent('100.000 đ');

    first.resolve({ status: 200, body: WEEKDAY_QUOTE });
    await waitFor(() => {
      expect(screen.getByTestId('quote-total')).toHaveTextContent('100.000 đ');
    });
    expect(screen.getByTestId('quote-day-type')).toHaveTextContent('Cuối tuần');
  });

  it('drops the old price when the same choice is priced again and refused', async () => {
    let calls = 0;
    api().on('POST /pricing/quote', () => {
      calls += 1;
      return calls === 1
        ? { status: 200, body: WEEKDAY_QUOTE }
        : apiError(422, 'QUOTE_DATE_OUT_OF_RANGE');
    });
    await renderSettled(<QuoteView />);
    await screen.findByLabelText('Ngày chơi');
    choose('2027-01-06', '930', '990');
    clickButton('Xem giá');
    expect(await screen.findByTestId('quote-total')).toHaveTextContent('80.000 đ');

    // Same choice again (e.g. the next day the date is out of range): the refusal must not
    // stand next to the price it replaces.
    clickButton('Xem giá');
    expect(
      await screen.findByText('Chỉ xem giá được từ hôm nay đến tối đa một năm tới.'),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('quote-result')).not.toBeInTheDocument();
  });

  it('hides the old price while the same choice is being priced again', async () => {
    const second = deferredReply();
    let calls = 0;
    api().on('POST /pricing/quote', () => {
      calls += 1;
      return calls === 1 ? { status: 200, body: WEEKDAY_QUOTE } : second.promise;
    });
    await renderSettled(<QuoteView />);
    await screen.findByLabelText('Ngày chơi');
    choose('2027-01-06', '930', '990');
    clickButton('Xem giá');
    await screen.findByTestId('quote-result');
    clickButton('Xem giá');
    expect(screen.queryByTestId('quote-result')).not.toBeInTheDocument();
    second.resolve({ status: 200, body: { ...WEEKDAY_QUOTE, totalAmount: 90_000 } });
    expect(await screen.findByTestId('quote-total')).toHaveTextContent('90.000 đ');
  });

  it('keeps a refusal for the new choice when an older answer arrives late', async () => {
    const first = deferredReply();
    let calls = 0;
    api().on('POST /pricing/quote', () => {
      calls += 1;
      return calls === 1 ? first.promise : apiError(422, 'OUTSIDE_OPENING_HOURS');
    });
    await renderSettled(<QuoteView />);
    await screen.findByLabelText('Ngày chơi');
    choose('2027-01-06', '930', '990');
    clickButton('Xem giá');
    fireEvent.change(screen.getByLabelText('Ngày chơi'), { target: { value: '2027-01-09' } });
    clickButton('Xem giá');
    expect(
      await screen.findByText('Khung giờ đã chọn nằm ngoài giờ mở cửa của cơ sở.'),
    ).toBeInTheDocument();
    first.resolve({ status: 200, body: WEEKDAY_QUOTE });
    await waitFor(() => {
      expect(screen.queryByTestId('quote-result')).not.toBeInTheDocument();
    });
    expect(
      screen.getByText('Khung giờ đã chọn nằm ngoài giờ mở cửa của cơ sở.'),
    ).toBeInTheDocument();
  });

  it('explains a refused quote in Vietnamese', async () => {
    api().on('POST /pricing/quote', apiError(422, 'QUOTE_DATE_OUT_OF_RANGE'));
    await renderSettled(<QuoteView />);
    await screen.findByLabelText('Ngày chơi');
    choose('2027-01-06', '930', '990');
    clickButton('Xem giá');
    expect(
      await screen.findByText('Chỉ xem giá được từ hôm nay đến tối đa một năm tới.'),
    ).toBeInTheDocument();
  });

  it('keeps the choice when a background refresh of the hours fails', async () => {
    const fake = api();
    const { queryClient } = await renderSettled(<QuoteView />);
    await screen.findByLabelText('Ngày chơi');
    choose('2027-01-06', '930', '990');
    fake.on('GET /pricing/hours', apiError(500, 'INTERNAL_ERROR'));
    await refreshInBackground(queryClient);
    expect(screen.getByLabelText('Giờ bắt đầu')).toHaveValue('930');
    expect(screen.getByLabelText('Giờ kết thúc')).toHaveValue('990');
  });
});
