'use client';

import {
  Calculator,
  CalendarDays,
  CalendarHeart,
  ChartColumn,
  ChevronRight,
  LandPlot,
  type LucideIcon,
  Search,
  Settings,
  Tags,
  Users,
  Wrench,
} from 'lucide-react';
import Link from 'next/link';
import { useSession } from '@/components/providers/auth-provider';
import { Badge } from '@/components/ui/badge';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { AdminPath, Role, ROLE_LABEL } from '@/lib/auth/roles';

interface Area {
  icon: LucideIcon;
  title: string;
  description: string;
  /** Roles that use this area; the API enforces the same rule. */
  roles: readonly Role[];
  /** Page of the area, once it exists. Areas without one are shown as coming later. */
  href?: string;
}

const AREAS: readonly Area[] = [
  {
    icon: Users,
    title: 'Người dùng',
    description: 'Tìm tài khoản, tạo tài khoản nhân viên, đổi vai trò, khóa và mở khóa.',
    roles: [Role.Admin],
    href: AdminPath.Users,
  },
  {
    icon: Settings,
    title: 'Cấu hình cơ sở',
    description: 'Thông tin cơ sở, giờ mở cửa, quy tắc đặt sân, đặt cọc và hủy lịch.',
    roles: [Role.Admin],
    href: AdminPath.Settings,
  },
  {
    icon: Search,
    title: 'Tra cứu khách hàng',
    description: 'Tìm tài khoản khách theo số điện thoại để gắn lịch đặt tại quầy.',
    roles: [Role.Staff, Role.Admin],
    href: AdminPath.Customers,
  },
  {
    icon: LandPlot,
    title: 'Sân',
    description: 'Thêm sân, sửa thông tin, ngừng hoạt động hoặc cho hoạt động trở lại.',
    roles: [Role.Staff, Role.Admin],
    href: AdminPath.Courts,
  },
  {
    icon: Wrench,
    title: 'Bảo trì sân',
    description: 'Lên lịch và hủy các khung bảo trì; sân không nhận lịch đặt trong khung đó.',
    roles: [Role.Staff, Role.Admin],
    href: AdminPath.Maintenance,
  },
  {
    icon: Tags,
    title: 'Bảng giá',
    description: 'Giá mỗi giờ theo khung giờ cho ngày thường, cuối tuần và ngày lễ.',
    roles: [Role.Admin],
    href: AdminPath.Prices,
  },
  {
    icon: CalendarHeart,
    title: 'Ngày lễ',
    description: 'Danh sách ngày lễ theo năm, được tính giá ngày lễ.',
    roles: [Role.Admin],
    href: AdminPath.Holidays,
  },
  {
    icon: Calculator,
    title: 'Xem giá',
    description: 'Tính giá, tiền cọc và số còn lại của một khung giờ để báo cho khách.',
    roles: [Role.Staff, Role.Admin],
    href: AdminPath.Quote,
  },
  {
    icon: CalendarDays,
    title: 'Lịch sân và đặt tại quầy',
    description: 'Lưới lịch theo ngày, check-in, thu tiền và hủy lịch.',
    roles: [Role.Staff, Role.Admin],
  },
  {
    icon: ChartColumn,
    title: 'Báo cáo',
    description: 'Doanh thu, lượt đặt và tỷ lệ sử dụng sân.',
    roles: [Role.Admin],
  },
];

function AreaCard({ area }: { area: Area }) {
  const { icon: Icon, title, description, href } = area;
  const header = (
    <CardHeader className="grid-cols-[auto_1fr_auto] gap-x-3">
      <span className="row-span-2 flex size-10 items-center justify-center rounded-md bg-accent text-accent-foreground">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <CardTitle className="flex flex-wrap items-center gap-2 text-base">
        {title}
        {href === undefined && <Badge variant="neutral">Sắp có</Badge>}
      </CardTitle>
      {href !== undefined && (
        <ChevronRight
          className="row-span-2 size-5 self-center text-muted-foreground"
          aria-hidden="true"
        />
      )}
      <CardDescription className="col-start-2">{description}</CardDescription>
    </CardHeader>
  );

  if (href === undefined) {
    return <Card className="h-full gap-0">{header}</Card>;
  }
  return (
    <Link
      href={href}
      className="block h-full rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <Card className="h-full gap-0 transition-colors hover:border-primary/40 hover:bg-accent/40">
        {header}
      </Card>
    </Link>
  );
}

/** Entry page of the admin area: the areas this role can open now, then those still to come. */
export function AdminOverview() {
  const { user } = useSession();
  if (user === null) {
    return null;
  }
  const areas = AREAS.filter((area) => area.roles.includes(user.role));
  const ready = areas.filter((area) => area.href !== undefined);
  const later = areas.filter((area) => area.href === undefined);

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Khu vực quản trị</h1>
          <Badge variant="info">{ROLE_LABEL[user.role]}</Badge>
        </div>
        <p className="text-muted-foreground">Xin chào {user.fullName}.</p>
      </div>

      <section aria-labelledby="areas-ready" className="space-y-3">
        <h2 id="areas-ready" className="text-lg font-semibold">
          Chức năng đang dùng được
        </h2>
        <ul className="grid gap-4 sm:grid-cols-2">
          {ready.map((area) => (
            <li key={area.title}>
              <AreaCard area={area} />
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="areas-later" className="space-y-3">
        <h2 id="areas-later" className="text-lg font-semibold">
          Đang được xây dựng
        </h2>
        <ul className="grid gap-4 sm:grid-cols-2">
          {later.map((area) => (
            <li key={area.title}>
              <AreaCard area={area} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
