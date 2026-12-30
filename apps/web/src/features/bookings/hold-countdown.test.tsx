import { act, render, screen } from '@testing-library/react';
import { formatCountdown, holdRemainingMs, useHoldCountdown } from './hold-countdown';

const SERVER_TIME = '2027-01-05T03:00:00.000Z';
const HOLD_END = '2027-01-05T03:10:00.000Z';

describe('holdRemainingMs', () => {
  it('counts on the server clock, whatever the device clock says', () => {
    // The device is 7 minutes fast: only the time elapsed since the answer comes from it.
    const receivedAt = Date.parse('2027-01-05T03:07:00.000Z');
    expect(holdRemainingMs(HOLD_END, SERVER_TIME, receivedAt, receivedAt)).toBe(600_000);
    expect(holdRemainingMs(HOLD_END, SERVER_TIME, receivedAt, receivedAt + 61_000)).toBe(539_000);
    expect(holdRemainingMs(HOLD_END, SERVER_TIME, receivedAt, receivedAt + 700_000)).toBe(0);
    // A tick older than the answer counts as no time elapsed.
    expect(holdRemainingMs(HOLD_END, SERVER_TIME, receivedAt, receivedAt - 5_000)).toBe(600_000);
  });

  it('formats minutes and seconds, rounding up', () => {
    expect(formatCountdown(600_000)).toBe('10:00');
    expect(formatCountdown(539_001)).toBe('9:00');
    expect(formatCountdown(59_000)).toBe('0:59');
    expect(formatCountdown(1)).toBe('0:01');
  });
});

function Countdown({
  receivedAt,
  onEnd,
  active = true,
}: {
  receivedAt: number;
  onEnd: () => void;
  active?: boolean;
}) {
  const remaining = useHoldCountdown(
    { holdExpiresAt: HOLD_END, serverTime: SERVER_TIME, receivedAt, active },
    onEnd,
  );
  return <p data-testid="left">{formatCountdown(remaining)}</p>;
}

describe('useHoldCountdown', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('ticks every second and asks the server once when it reaches 0', () => {
    const onEnd = jest.fn();
    render(<Countdown receivedAt={Date.now()} onEnd={onEnd} />);
    expect(screen.getByTestId('left')).toHaveTextContent('10:00');
    act(() => {
      jest.advanceTimersByTime(5_000);
    });
    expect(screen.getByTestId('left')).toHaveTextContent('9:55');
    act(() => {
      jest.advanceTimersByTime(595_000);
    });
    expect(screen.getByTestId('left')).toHaveTextContent('0:00');
    act(() => {
      jest.advanceTimersByTime(10_000);
    });
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('starts again from a new answer (reload, tab back in view)', () => {
    const onEnd = jest.fn();
    const first = Date.now();
    const { rerender } = render(<Countdown receivedAt={first} onEnd={onEnd} />);
    act(() => {
      jest.advanceTimersByTime(120_000);
    });
    expect(screen.getByTestId('left')).toHaveTextContent('8:00');
    // A refetch arrives: same server time in this fixture, received now.
    rerender(<Countdown receivedAt={Date.now()} onEnd={onEnd} />);
    expect(screen.getByTestId('left')).toHaveTextContent('10:00');
  });

  it('runs no timer for a booking without an active hold', () => {
    const onEnd = jest.fn();
    render(<Countdown receivedAt={Date.now()} onEnd={onEnd} active={false} />);
    expect(screen.getByTestId('left')).toHaveTextContent('0:00');
    act(() => {
      jest.advanceTimersByTime(700_000);
    });
    expect(onEnd).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });
});
