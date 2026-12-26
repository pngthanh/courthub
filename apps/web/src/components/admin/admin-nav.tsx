'use client';

import {
  Calculator,
  CalendarHeart,
  LandPlot,
  LayoutDashboard,
  type LucideIcon,
  Search,
  Settings,
  Tags,
  Users,
  Wrench,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from '@/components/providers/auth-provider';
import { AdminPath, canVisit } from '@/lib/auth/roles';
import { cn } from '@/lib/utils';

interface NavItem {
  href: string;
  label: string;
  icon: LucideIcon;
}

/** Pages of the admin area that exist (M4, M5). Later modules add theirs. */
const ITEMS: readonly NavItem[] = [
  { href: AdminPath.Overview, label: 'Tổng quan', icon: LayoutDashboard },
  { href: AdminPath.Courts, label: 'Sân', icon: LandPlot },
  { href: AdminPath.Maintenance, label: 'Bảo trì', icon: Wrench },
  { href: AdminPath.Prices, label: 'Bảng giá', icon: Tags },
  { href: AdminPath.Holidays, label: 'Ngày lễ', icon: CalendarHeart },
  { href: AdminPath.Quote, label: 'Xem giá', icon: Calculator },
  { href: AdminPath.Users, label: 'Người dùng', icon: Users },
  { href: AdminPath.Customers, label: 'Tra cứu khách hàng', icon: Search },
  { href: AdminPath.Settings, label: 'Cấu hình cơ sở', icon: Settings },
];

function isCurrent(pathname: string, href: string): boolean {
  return href === AdminPath.Overview
    ? pathname === href
    : pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Navigation of the admin area, by role: staff do not see user management, settings, prices and
 * holidays (the API refuses them anyway). A row of tabs that scrolls sideways on phones, a sidebar from 1024 px.
 */
export function AdminNav() {
  const { user } = useSession();
  const pathname = usePathname();
  if (user === null) {
    return null;
  }
  const items = ITEMS.filter((item) => canVisit(item.href, user.role));

  return (
    <nav aria-label="Quản trị" className="lg:w-56 lg:shrink-0">
      <ul className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 lg:flex-col lg:overflow-visible">
        {items.map(({ href, label, icon: Icon }) => {
          const current = isCurrent(pathname, href);
          return (
            <li key={href} className="shrink-0">
              <Link
                href={href}
                aria-current={current ? 'page' : undefined}
                className={cn(
                  'flex h-10 items-center gap-2 rounded-md px-3 text-sm font-medium whitespace-nowrap outline-none',
                  'hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring',
                  current ? 'bg-accent text-accent-foreground' : 'text-muted-foreground',
                )}
              >
                <Icon className="size-4" aria-hidden="true" />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
