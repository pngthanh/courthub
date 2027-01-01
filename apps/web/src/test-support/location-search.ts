import { useMemo, useSyncExternalStore } from 'react';

/**
 * Search params that follow window.location in component tests, as Next.js does in the browser
 * when a page calls history.pushState or replaceState (and on Back). The plain navigation mock
 * returns fixed params; pages that keep their state in the address need this one:
 *
 *   jest.mock('next/navigation', () => ({
 *     ...jest.requireActual('../../test-support/next-navigation').mock,
 *     useSearchParams: jest.requireActual('../../test-support/location-search').useLocationSearch,
 *   }));
 */

const CHANGE = 'test-location-change';
let installed = false;

export function installHistoryEvents(): void {
  if (installed) {
    return;
  }
  installed = true;
  for (const name of ['pushState', 'replaceState'] as const) {
    const original = window.history[name].bind(window.history);
    window.history[name] = (...args: Parameters<History['pushState']>) => {
      original(...args);
      window.dispatchEvent(new Event(CHANGE));
    };
  }
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE, onChange);
  window.addEventListener('popstate', onChange);
  return () => {
    window.removeEventListener(CHANGE, onChange);
    window.removeEventListener('popstate', onChange);
  };
}

export function useLocationSearch(): URLSearchParams {
  installHistoryEvents();
  const search = useSyncExternalStore(
    subscribe,
    () => window.location.search,
    () => '',
  );
  return useMemo(() => new URLSearchParams(search), [search]);
}
