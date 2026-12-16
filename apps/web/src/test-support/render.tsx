import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, waitFor } from '@testing-library/react';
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
