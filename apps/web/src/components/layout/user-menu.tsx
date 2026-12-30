'use client';

import {
  Calculator,
  CalendarDays,
  ChevronDown,
  LayoutDashboard,
  LogOut,
  UserRound,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { useAuthActions } from '@/components/providers/auth-provider';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ADMIN_AREA_PATH, MY_BOOKINGS_PATH, QUOTE_PATH, Role, ROLE_LABEL } from '@/lib/auth/roles';
import type { SessionUser } from '@/lib/auth/session-types';

/** "Nguyễn Văn An" → "A": the given name comes last in Vietnamese names. */
function initialOf(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  return (parts[parts.length - 1] ?? fullName).charAt(0).toLocaleUpperCase('vi');
}

export function UserMenu({ user }: { user: SessionUser }) {
  const { signOut } = useAuthActions();
  const [signingOut, setSigningOut] = useState(false);
  const canManage = user.role !== Role.Customer;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex h-10 items-center gap-2 rounded-md px-1.5 text-sm font-medium outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring sm:px-2"
        aria-label={`Tài khoản của ${user.fullName}`}
      >
        <span
          aria-hidden="true"
          className="flex size-8 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground"
        >
          {initialOf(user.fullName)}
        </span>
        <span className="hidden max-w-40 truncate md:inline">{user.fullName}</span>
        <ChevronDown className="size-4 text-muted-foreground" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel className="space-y-1">
          <p className="truncate font-semibold">{user.fullName}</p>
          <p className="truncate text-xs font-normal text-muted-foreground">{user.email}</p>
          <Badge variant={canManage ? 'info' : 'neutral'}>{ROLE_LABEL[user.role]}</Badge>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {canManage && (
          <DropdownMenuItem asChild>
            <Link href={ADMIN_AREA_PATH}>
              <LayoutDashboard aria-hidden="true" />
              Khu vực quản trị
            </Link>
          </DropdownMenuItem>
        )}
        {!canManage && (
          <DropdownMenuItem asChild>
            <Link href={MY_BOOKINGS_PATH}>
              <CalendarDays aria-hidden="true" />
              Lịch đặt của tôi
            </Link>
          </DropdownMenuItem>
        )}
        {!canManage && (
          <DropdownMenuItem asChild>
            <Link href={QUOTE_PATH}>
              <Calculator aria-hidden="true" />
              Xem giá thuê sân
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild>
          <Link href="/account">
            <UserRound aria-hidden="true" />
            Tài khoản của tôi
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={signingOut}
          onSelect={() => {
            setSigningOut(true);
            void signOut().finally(() => {
              setSigningOut(false);
            });
          }}
        >
          <LogOut aria-hidden="true" />
          {signingOut ? 'Đang đăng xuất…' : 'Đăng xuất'}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
