'use client';

import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from 'react';
import * as authApi from '@/features/auth/auth-api';
import { forgetAllIntents } from '@/features/bookings/booking-intent';
import { announceAuthEvent, listenToAuthEvents } from '@/lib/auth/auth-channel';
import { recheckSession } from '@/lib/auth/session-recheck';
import { refreshSession } from '@/lib/auth/session-refresh';
import {
  endSession,
  getServerSessionSnapshot,
  getSessionSnapshot,
  markSessionLoading,
  markSessionUnavailable,
  type SessionSnapshot,
  startSession,
  subscribeToSession,
  updateSessionUser,
} from '@/lib/auth/session-store';
import type { SessionUser } from '@/lib/auth/session-types';

interface AuthActions {
  signIn: (input: authApi.LoginInput) => Promise<SessionUser>;
  signUp: (input: authApi.RegisterInput) => Promise<SessionUser>;
  signOut: () => Promise<void>;
  /** Changes the password; this tab continues with the new session the API returns. */
  changePassword: (input: authApi.PasswordChange) => Promise<void>;
  updateProfile: (changes: authApi.ProfileChanges) => Promise<SessionUser>;
  /** Tries again to restore the session after the API was unreachable. */
  retrySessionCheck: () => void;
}

const AuthActionsContext = createContext<AuthActions | null>(null);

/** Restores the session from the refresh cookie; any outcome leaves `loading`. */
function restoreSession(): void {
  refreshSession().catch(() => {
    markSessionUnavailable();
  });
}

/**
 * Owns the session of this tab: restores it once when the app starts (a reload keeps the user
 * signed in), keeps tabs in sync, checks the user again when the tab comes back into view (an
 * Admin may have changed the role or locked the account), and offers the sign-in and sign-out
 * actions.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  useEffect(() => {
    // Back in view after a while: an Admin may have changed this account's role or locked it.
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void recheckSession();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, []);

  useEffect(() => {
    // Signing out is not the only way an account leaves a tab: its session may expire or be
    // revoked, or another tab may sign in as someone else. Whatever the way, the next account
    // starts from an empty cache; the same account signing in again keeps its data and its keys.
    let account = getSessionSnapshot().user?.id;
    return subscribeToSession(() => {
      const next = getSessionSnapshot().user?.id;
      if (next === undefined || next === account) {
        return;
      }
      if (account !== undefined) {
        queryClient.clear();
        forgetAllIntents();
      }
      account = next;
    });
  }, [queryClient]);

  useEffect(() => {
    restoreSession();
    return listenToAuthEvents((event) => {
      if (event === 'signed-out') {
        endSession({ signedOut: true });
        queryClient.clear();
        forgetAllIntents();
      } else {
        // Another tab signed in (maybe as someone else): take over the cookie's session.
        restoreSession();
      }
    });
  }, [queryClient]);

  const signIn = useCallback(async (input: authApi.LoginInput) => {
    const session = await authApi.login(input);
    startSession(session);
    announceAuthEvent('signed-in');
    return session.user;
  }, []);

  const signUp = useCallback(async (input: authApi.RegisterInput) => {
    const session = await authApi.register(input);
    startSession(session);
    announceAuthEvent('signed-in');
    return session.user;
  }, []);

  const signOut = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Signing out locally must work even when the API is unreachable; the refresh token then
      // simply expires on its own.
    }
    endSession({ signedOut: true });
    // No data of this user stays in the cache, or in this tab's storage, for whoever uses the
    // browser next.
    queryClient.clear();
    forgetAllIntents();
    announceAuthEvent('signed-out');
  }, [queryClient]);

  const changePassword = useCallback(async (input: authApi.PasswordChange) => {
    startSession(await authApi.changePassword(input));
  }, []);

  const updateProfile = useCallback(async (changes: authApi.ProfileChanges) => {
    const user = await authApi.updateProfile(changes);
    updateSessionUser(user);
    return user;
  }, []);

  const retrySessionCheck = useCallback(() => {
    markSessionLoading();
    restoreSession();
  }, []);

  const actions = useMemo<AuthActions>(
    () => ({ signIn, signUp, signOut, changePassword, updateProfile, retrySessionCheck }),
    [signIn, signUp, signOut, changePassword, updateProfile, retrySessionCheck],
  );

  return <AuthActionsContext.Provider value={actions}>{children}</AuthActionsContext.Provider>;
}

/** Status and user of the session; re-renders when they change. */
export function useSession(): SessionSnapshot {
  return useSyncExternalStore(subscribeToSession, getSessionSnapshot, getServerSessionSnapshot);
}

export function useAuthActions(): AuthActions {
  const actions = useContext(AuthActionsContext);
  if (actions === null) {
    throw new Error('useAuthActions must be used inside <AuthProvider>');
  }
  return actions;
}
