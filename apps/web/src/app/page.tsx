import { CalendarCheck, ChartColumn, Wallet } from 'lucide-react';
import Link from 'next/link';
import { SiteFooter } from '@/components/layout/site-footer';
import { SiteHeader } from '@/components/layout/site-header';
import { Button } from '@/components/ui/button';
import { SystemStatusCard } from '@/features/system-status/system-status-card';
import { BOOKING_PATH, QUOTE_PATH } from '@/lib/auth/roles';

/**
 * Start page. It introduces the product, links to online booking (M6) and proves that the web
 * app, the API and the database are connected. Only what works is offered; the rest is listed as
 * planned.
 */
const PLANNED_CAPABILITIES = [
  {
    icon: Wallet,
    title: 'Thanh toán và ví CourtHub',
    description: 'Đặt cọc, thanh toán qua VNPay Sandbox và nhận hoàn tiền vào ví demo.',
  },
  {
    icon: ChartColumn,
    title: 'Vận hành và báo cáo',
    description: 'Lưới lịch cho nhân viên, doanh thu và tỷ lệ sử dụng sân cho chủ sân.',
  },
];

export default function HomePage() {
  return (
    <>
      <SiteHeader />

      <main id="main-content" className="flex-1">
        <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-12 sm:px-6 lg:grid-cols-2 lg:items-start lg:gap-16 lg:py-20">
          <section aria-labelledby="hero-title" className="space-y-6">
            <p className="text-sm font-semibold tracking-wide text-primary uppercase">
              Hệ thống đặt và quản lý sân cầu lông
            </p>
            <h1
              id="hero-title"
              className="text-3xl leading-tight font-bold tracking-tight text-balance sm:text-4xl"
            >
              Đặt sân nhanh cho người chơi, vận hành gọn gàng cho chủ sân.
            </h1>
            <p className="max-w-prose text-base text-muted-foreground sm:text-lg">
              CourtHub đang trong giai đoạn xây dựng. Khách hàng đã có thể xem sân trống, xem giá và
              giữ chỗ trực tuyến; đặt cọc và thanh toán sẽ có ở các phiên bản sau.
            </p>
            <div className="flex flex-wrap gap-3">
              <Button asChild size="lg">
                <Link href={BOOKING_PATH}>
                  <CalendarCheck aria-hidden="true" />
                  Đặt sân
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href={QUOTE_PATH}>Xem giá</Link>
              </Button>
            </div>

            <div>
              <h2 className="mb-3 text-sm font-semibold text-foreground">
                Chức năng đang phát triển
              </h2>
              <ul className="space-y-3">
                {PLANNED_CAPABILITIES.map(({ icon: Icon, title, description }) => (
                  <li key={title} className="flex gap-3">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-accent text-accent-foreground">
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <div>
                      <p className="font-medium">{title}</p>
                      <p className="text-sm text-muted-foreground">{description}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          <SystemStatusCard />
        </div>
      </main>

      <SiteFooter />
    </>
  );
}
