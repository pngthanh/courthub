import { act, renderHook } from '@testing-library/react';
import { useDebouncedValue } from './use-debounced-value';

describe('useDebouncedValue', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('gives the first value at once, then a new value only once it stops changing', () => {
    jest.useFakeTimers();
    const { result, rerender } = renderHook(({ value }) => useDebouncedValue(value, 250), {
      initialProps: { value: '2027-01-06' },
    });
    expect(result.current).toBe('2027-01-06');
    rerender({ value: '2027-01-07' });
    act(() => {
      jest.advanceTimersByTime(200);
    });
    rerender({ value: '2027-01-08' });
    act(() => {
      jest.advanceTimersByTime(200);
    });
    expect(result.current).toBe('2027-01-06');
    act(() => {
      jest.advanceTimersByTime(50);
    });
    expect(result.current).toBe('2027-01-08');
  });
});
