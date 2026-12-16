'use client';

import { CalendarDays, ChartColumn, LandPlot, type LucideIcon, Users } from 'lucide-react';
import { useSession } from '@/components/providers/auth-provider';
import { Badge } from '@/components/ui/badge';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Role, ROLE_LABEL } from '@/lib/auth/roles';

interface Area {
  icon: LucideIcon;
  title: string;
  description: string;
  /** Roles that will use this area; the API enforces the same rule. */
  roles: readonly Role[];
}

const AREAS: readonly Area[] = [
  {
    icon: CalendarDays,
    title: 'Lịch sân và đặt tại quầy',
    description: 'Lưới lịch theo ngày, check-in, thu tiền và hủy lịch.',
    roles: [Role.Staff, Role.Admin],
  },
  {
    icon: LandPlot,
    title: 'Sân, bảo trì và bảng giá',
    description: 'Thêm sân, lên lịch bảo trì, cập nhật giá theo khung giờ.',
    roles: [Role.Admin],
  },
  {
    icon: Users,
    title: 'Người dùng và cấu hình',
    description: 'Tạo tài khoản nhân viên, khóa tài khoản, giờ mở cửa.',
    roles: [Role.Admin],
  },
  {
    icon: ChartColumn,
    title: 'Báo cáo',
    description: 'Doanh thu, lượt đặt và tỷ lệ sử dụng sân.',
    roles: [Role.Admin],
  },
];

/**
 * Entry page of the admin area for staff and admins. The management screens are not built yet;
 * the page says so plainly instead of showing controls that do nothing.
 */
export function AdminOverview() {
  const { user } = useSession();
  if (user === null) {
    return null;
  }
  const areas = AREAS.filter((area) => area.roles.includes(user.role));

  return (
    <div className="mx-auto w-full max-w-6xl space-y-8 px-4 py-8 sm:px-6 lg:py-12">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Khu vực quản trị</h1>
          <Badge variant="info">{ROLE_LABEL[user.role]}</Badge>
        </div>
        <p className="text-muted-foreground">
          Xin chào {user.fullName}. Các chức năng quản lý bên dưới đang được xây dựng và sẽ lần lượt
          có mặt tại đây.
        </p>
      </div>

      <ul className="grid gap-4 sm:grid-cols-2" aria-label="Chức năng quản trị">
        {areas.map(({ icon: Icon, title, description }) => (
          <li key={title}>
            <Card className="h-full gap-0">
              <CardHeader className="grid-cols-[auto_1fr] gap-x-3">
                <span className="row-span-2 flex size-10 items-center justify-center rounded-md bg-accent text-accent-foreground">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                  {title}
                  <Badge variant="neutral">Sắp có</Badge>
                </CardTitle>
                <CardDescription>{description}</CardDescription>
              </CardHeader>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}
