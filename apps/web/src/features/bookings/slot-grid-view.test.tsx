import { fireEvent, render, screen } from '@testing-library/react';
import { availability as sample, COURT_A, COURT_B } from '@/test-support/m6-fixtures';
import type { Availability } from './bookings-api';
import { SlotGridView } from './slot-grid-view';

const DAY = sample() as Availability;

function cellOf(code: string, minute: number): HTMLElement {
  const found = document.querySelector<HTMLElement>(
    `[data-grid-court="${code}"] [data-minute="${String(minute)}"]`,
  );
  if (found === null) {
    throw new Error(`no cell ${code} ${String(minute)}`);
  }
  return found;
}

describe('SlotGridView', () => {
  it('names every cell with court, time and state, shown by icon or pattern besides colour', () => {
    render(
      <SlotGridView
        availability={DAY}
        selection={{ courtId: COURT_B.id, start: 600, end: 660 }}
        onPickStart={jest.fn()}
      />,
    );
    expect(screen.getByRole('grid')).toHaveAccessibleName(
      'Lịch trống ngày 2027-01-06, giờ Việt Nam',
    );
    expect(screen.getByRole('grid')).toHaveAccessibleDescription(/phím mũi tên/);
    expect(cellOf('C01', 930)).toHaveAccessibleName('Sân 1, 15:30–16:00, đã kín');
    expect(cellOf('C01', 900)).toHaveAccessibleName(
      'Sân 1, 15:00–15:30, còn trống nhưng không đủ thời lượng tối thiểu để bắt đầu',
    );
    expect(cellOf('C01', 300)).toHaveAccessibleName(
      'Sân 1, 05:00–05:30, còn trống, chọn làm giờ bắt đầu',
    );
    expect(cellOf('C02', 630)).toHaveAccessibleName('Sân 2, 10:30–11:00, đang chọn');
    expect(cellOf('C02', 630).closest('td')).toHaveAttribute('aria-selected', 'true');
    expect(cellOf('C01', 930).querySelector('svg')).not.toBeNull();
    expect(cellOf('C02', 600).querySelector('svg')).not.toBeNull();
    expect(cellOf('C01', 900)).toHaveAttribute('aria-disabled', 'true');
  });

  it('is one Tab stop; arrows, Home/End and Ctrl+Home/End move the focus', () => {
    render(<SlotGridView availability={DAY} selection={undefined} onPickStart={jest.fn()} />);
    const stops = [...document.querySelectorAll('[data-minute]')].filter(
      (element) => element.getAttribute('tabindex') === '0',
    );
    expect(stops).toEqual([cellOf('C01', 300)]);
    const grid = screen.getByRole('grid');
    cellOf('C01', 300).focus();
    fireEvent.keyDown(grid, { key: 'ArrowRight' });
    expect(cellOf('C01', 330)).toHaveFocus();
    fireEvent.keyDown(grid, { key: 'ArrowDown' });
    expect(cellOf('C02', 330)).toHaveFocus();
    fireEvent.keyDown(grid, { key: 'ArrowDown' }); // last row: stays
    expect(cellOf('C02', 330)).toHaveFocus();
    fireEvent.keyDown(grid, { key: 'End' });
    expect(cellOf('C02', 1350)).toHaveFocus();
    fireEvent.keyDown(grid, { key: 'Home' });
    expect(cellOf('C02', 300)).toHaveFocus();
    fireEvent.keyDown(grid, { key: 'ArrowUp' });
    expect(cellOf('C01', 300)).toHaveFocus();
    fireEvent.keyDown(grid, { key: 'End', ctrlKey: true });
    expect(cellOf('C02', 1350)).toHaveFocus();
    fireEvent.keyDown(grid, { key: 'Home', ctrlKey: true });
    expect(cellOf('C01', 300)).toHaveFocus();
    expect(cellOf('C01', 300)).toHaveAttribute('tabindex', '0');
    expect(cellOf('C02', 1350)).toHaveAttribute('tabindex', '-1');
  });

  it('picks only cells where a booking may start (Enter or Space press the focused button)', () => {
    const onPickStart = jest.fn();
    render(<SlotGridView availability={DAY} selection={undefined} onPickStart={onPickStart} />);
    fireEvent.click(cellOf('C01', 930));
    fireEvent.click(cellOf('C01', 900));
    expect(onPickStart).not.toHaveBeenCalled();
    fireEvent.click(cellOf('C01', 990));
    expect(onPickStart).toHaveBeenCalledWith(expect.objectContaining({ id: COURT_A.id }), 990);
  });
});
