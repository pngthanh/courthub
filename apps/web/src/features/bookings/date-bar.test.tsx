import { fireEvent, render, screen } from '@testing-library/react';
import { DateBar } from './date-bar';

function renderBar(date: string, onChange = jest.fn()) {
  render(
    <DateBar date={date} earliestDate="2027-01-05" latestDate="2027-01-08" onChange={onChange} />,
  );
  return onChange;
}

describe('DateBar', () => {
  it('limits the date field and the quick days to the window of the API', () => {
    renderBar('2027-01-06');
    const field = screen.getByLabelText('Ngày (giờ Việt Nam)');
    expect(field).toHaveAttribute('min', '2027-01-05');
    expect(field).toHaveAttribute('max', '2027-01-08');
    const quick = [...document.querySelectorAll('[data-quick-date]')].map((button) =>
      button.getAttribute('data-quick-date'),
    );
    expect(quick).toEqual(['2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08']);
    expect(screen.getByRole('button', { name: /Ngày mai/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: /Hôm nay/ })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByText(/Đặt được từ 05\/01\/2027 đến 08\/01\/2027/)).toBeInTheDocument();
  });

  it('no day before the first or after the last day of the window', () => {
    renderBar('2027-01-05');
    expect(screen.getByRole('button', { name: 'Ngày trước' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Ngày sau' })).toBeEnabled();
  });

  it('the last day: next is disabled, previous moves one day', () => {
    const onChange = renderBar('2027-01-08');
    expect(screen.getByRole('button', { name: 'Ngày sau' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Ngày trước' }));
    expect(onChange).toHaveBeenCalledWith('2027-01-07');
  });
});
