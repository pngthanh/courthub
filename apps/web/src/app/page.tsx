import { CalendarCheck, ChartColumn, Wallet } from 'lucide-react';
import { Logo } from '@/components/brand/logo';
import { Badge } from '@/components/ui/badge';
import { SystemStatusCard } from '@/features/system-status/system-status-card';

/**
 * M1 start page. It introduces the product and proves that the web app, the API and the database
 * are connected. Booking features replace it in later modules; nothing here pretends to work yet.
 */
const PLANNED_CAPABILITIES = [
  {
    icon: CalendarCheck,
    title: 'Đặt sân theo thời gian thực',
    description: 'Xem lịch trống và giữ chỗ chỉ trong vài bước.',
  },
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
      <header className="border-b bg-card">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
          <Logo />
          <Badge variant="outline">Bản phát triển</Badge>
        </div>
      </header>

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
              CourtHub đang trong giai đoạn xây dựng. Trang này dùng để kiểm tra kết nối giữa giao
              diện web, API và cơ sở dữ liệu trước khi các chức năng đặt sân được phát triển.
            </p>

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

      <footer className="border-t bg-card">
        <div className="mx-auto w-full max-w-6xl px-4 py-6 text-sm text-muted-foreground sm:px-6">
          CourtHub · Dự án cá nhân, không xử lý giao dịch tiền thật.
        </div>
      </footer>
    </>
  );
}
