'use client';

import { useEffect, useState } from 'react';

/**
 * `value`, once it stayed the same for `delayMs`. For inputs that should not send a request per
 * change, such as clicking "next day" several times: only the date the customer stops at is asked.
 */
export function useDebouncedValue<T>(value: T, delayMs: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSettled(value);
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [value, delayMs]);
  return settled;
}
