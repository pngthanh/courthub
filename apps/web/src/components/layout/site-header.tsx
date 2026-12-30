'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Logo } from '@/components/brand/logo';
import { useSession } from '@/components/providers/auth-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  ADMIN_AREA_PATH,
  BOOKING_PATH,
  isAdminAreaPath,
  loginPathFor,
  QUOTE_PATH,
  Role,
} from '@/lib/auth/roles';
import { cn } from '@/lib/utils';
import { UserMenu } from './user-menu';

const navLink =
  'inline-flex h-9 items-center rounded-md px-2 text-sm font-medium whitespace-nowrap outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring sm:px-3';

/** Top bar of every page: brand, navigation for the role, and the account area. */
export function SiteHeader() {
  const { status, user } = useSession();
  const pathname = usePathname();
  const canManage = user !== null && user.role !== Role.Customer;
  // Unknown while the session is checked: nothing is shown that the role may take away again.
  const showCustomerLinks = status !== 'loading' && !canManage;

  return (
    <header className="border-b bg-card">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            href="/"
            className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Logo />
          </Link>
          <Badge variant="outline" className="hidden sm:inline-flex">
            Bản phát triển
          </Badge>
        </div>

        <nav aria-label="Điều hướng chính" className="flex items-center gap-1 sm:gap-2">
          {showCustomerLinks && (
            // Customers and visitors (who sign in first): staff use the quote of the admin area.
            <>
              <Link
                href={BOOKING_PATH}
                aria-current={pathname === BOOKING_PATH ? 'page' : undefined}
                className={cn(
                  navLink,
                  pathname === BOOKING_PATH && 'bg-accent text-accent-foreground',
                )}
              >
                Đặt sân
              </Link>
              <Link
                href={QUOTE_PATH}
                aria-current={pathname === QUOTE_PATH ? 'page' : undefined}
                className={cn(
                  navLink,
                  // On a phone the bar keeps booking only; customers find the quote in their menu.
                  'hidden sm:inline-flex',
                  pathname === QUOTE_PATH && 'bg-accent text-accent-foreground',
                )}
              >
                Xem giá
              </Link>
            </>
          )}
          {canManage && (
            <Link
              href={ADMIN_AREA_PATH}
              aria-current={isAdminAreaPath(pathname) ? 'page' : undefined}
              className={cn(
                'hidden h-9 items-center rounded-md px-3 text-sm font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring sm:inline-flex',
                isAdminAreaPath(pathname) && 'bg-accent text-accent-foreground',
              )}
            >
              Quản trị
            </Link>
          )}
          {status === 'loading' ? (
            <>
              <span className="sr-only">Đang kiểm tra phiên đăng nhập…</span>
              <Skeleton className="h-9 w-24 sm:w-32" />
            </>
          ) : status === 'authenticated' && user !== null ? (
            <UserMenu user={user} />
          ) : (
            <>
              <Button variant="ghost" size="sm" asChild>
                <Link href={loginPathFor(pathname)}>Đăng nhập</Link>
              </Button>
              <Button size="sm" asChild>
                <Link href="/register">Đăng ký</Link>
              </Button>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
