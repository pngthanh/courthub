import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';
import { AuthProvider } from '@/components/providers/auth-provider';
import { getSessionSnapshot } from '@/lib/auth/session-store';

/** Renders `ui` inside the providers of the app (TanStack Query without retries, auth). */
export function renderWithProviders(ui: ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>{ui}</AuthProvider>
      </QueryClientProvider>,
    ),
  };
}

/**
 * renderWithProviders, then waits until the session restore that AuthProvider starts on mount
 * has finished, so its state update happens inside React's act() and not in the middle of the
 * test.
 */
export async function renderSettled(ui: ReactElement) {
  const rendered = renderWithProviders(ui);
  await waitFor(() => {
    expect(getSessionSnapshot().status).not.toBe('loading');
  });
  return rendered;
}

/**
 * Reads again everything on the page, as TanStack Query does by itself when the network returns
 * or the window gets the focus, and waits until the page shows the outcome.
 */
export async function refreshInBackground(queryClient: QueryClient): Promise<void> {
  await act(async () => {
    await queryClient.refetchQueries();
    // The results are handed to the components in a timer, not in the promise.
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}
