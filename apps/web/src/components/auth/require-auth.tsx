'use client';

import { usePathname, useRouter } from 'next/navigation';
import { Fragment, type ReactNode, useEffect } from 'react';
import { PageLoading, SessionUnavailable } from '@/components/layout/page-status';
import { useAuthActions, useSession } from '@/components/providers/auth-provider';
import { homePathFor, loginPathFor, type Role } from '@/lib/auth/roles';

/**
 * Shows `children` only to a signed-in user with one of `roles` (any role when omitted).
 *
 * - Not signed in: goes to the login page, which brings the user back here afterwards (same path
 *   and query string); after an explicit sign-out it goes to the home page instead.
 * - Wrong role (e.g. a customer opening /admin): goes to that role's home page.
 *
 * This only shapes navigation. Every API call is checked again by the server with the role
 * stored in the database, so hiding a page is never what protects the data.
 */
export function RequireAuth({ roles, children }: { roles?: readonly Role[]; children: ReactNode }) {
  const { status, user, signedOut } = useSession();
  const { retrySessionCheck } = useAuthActions();
  const router = useRouter();
  const pathname = usePathname();

  const allowed = user !== null && (roles === undefined || roles.includes(user.role));

  useEffect(() => {
    if (status === 'anonymous') {
      // The query string is part of where the user was (the booking page keeps the chosen date,
      // times and court in it). It is read from the address here rather than with
      // useSearchParams, which would need a Suspense boundary around every protected page.
      const here = `${pathname}${window.location.search}`;
      router.replace(signedOut === true ? '/' : loginPathFor(here));
    } else if (status === 'authenticated' && user !== null && !allowed) {
      router.replace(homePathFor(user.role));
    }
  }, [status, user, allowed, signedOut, router, pathname]);

  if (status === 'authenticated' && allowed) {
    // One instance of the page per account: when the account of this tab changes, nothing the
    // previous one typed or loaded stays on screen.
    return <Fragment key={user.id}>{children}</Fragment>;
  }
  if (status === 'unavailable') {
    return <SessionUnavailable onRetry={retrySessionCheck} />;
  }
  return (
    <PageLoading
      label={status === 'loading' ? 'Đang kiểm tra phiên đăng nhập…' : 'Đang chuyển trang…'}
    />
  );
}
