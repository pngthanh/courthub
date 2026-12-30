'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * The hold countdown runs on the server's clock, not on the device's: the API sends its time
 * (`serverTime`) with every booking, and the page notes when that answer arrived. The device
 * clock may be minutes off; only the time elapsed since the answer is taken from it.
 *
 *   remaining = holdExpiresAt − (serverTime + (now − receivedAt))
 *
 * The answer is a little late (network time), so the countdown may show up to that much more
 * than is left; the server decides anyway, and the page asks it again when the count reaches 0,
 * when the tab comes back into view, and on reload.
 */
export function holdRemainingMs(
  holdExpiresAt: string,
  serverTime: string,
  receivedAt: number,
  now: number,
): number {
  // A tick taken before the answer arrived counts as "no time elapsed", never as negative time.
  const serverNow = Date.parse(serverTime) + Math.max(0, now - receivedAt);
  return Math.max(0, Date.parse(holdExpiresAt) - serverNow);
}

/** "9:05", "0:59": minutes and seconds left, rounded up so 0:00 only shows at the end. */
export function formatCountdown(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

/**
 * Milliseconds left of a hold, re-rendered every second. Calls `onEnd` once when the count reaches
 * 0 (the page then asks the server for the real state). `active` false: no timer at all.
 */
export function useHoldCountdown(
  hold: { holdExpiresAt: string | null; serverTime: string; receivedAt: number; active: boolean },
  onEnd: () => void,
): number {
  const { holdExpiresAt, serverTime, receivedAt, active } = hold;
  const [now, setNow] = useState(() => Date.now());
  const endRef = useRef(onEnd);
  const endedFor = useRef<string | null>(null);

  useEffect(() => {
    endRef.current = onEnd;
  }, [onEnd]);

  const remaining =
    active && holdExpiresAt !== null
      ? holdRemainingMs(holdExpiresAt, serverTime, receivedAt, now)
      : 0;

  useEffect(() => {
    if (!active || holdExpiresAt === null) {
      return undefined;
    }
    // A new answer from the server (reload, refetch) restarts the timer; until its first tick the
    // count uses the answer's own time (holdRemainingMs ignores a tick older than the answer).
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [active, holdExpiresAt, serverTime, receivedAt]);

  useEffect(() => {
    if (!active || holdExpiresAt === null || remaining > 0) {
      return;
    }
    // Once per answer: if the server still reports the hold as running, the next answer (a new
    // serverTime) may end it again.
    const marker = `${holdExpiresAt}|${serverTime}`;
    if (endedFor.current !== marker) {
      endedFor.current = marker;
      endRef.current();
    }
  }, [active, holdExpiresAt, serverTime, remaining]);

  return remaining;
}
