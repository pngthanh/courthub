import type { Metadata, Viewport } from 'next';
// Be Vietnam Pro is self-hosted from npm: no request to Google Fonts at build or run time,
// and the Vietnamese subset is included.
import '@fontsource/be-vietnam-pro/400.css';
import '@fontsource/be-vietnam-pro/500.css';
import '@fontsource/be-vietnam-pro/600.css';
import '@fontsource/be-vietnam-pro/700.css';
import { AuthProvider } from '@/components/providers/auth-provider';
import { QueryProvider } from '@/components/providers/query-provider';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'CourtHub – Đặt và quản lý sân cầu lông',
    template: '%s · CourtHub',
  },
  description:
    'CourtHub giúp khách đặt sân cầu lông nhanh chóng và giúp chủ sân quản lý lịch, thanh toán, báo cáo tập trung.',
  applicationName: 'CourtHub',
};

export const viewport: Viewport = {
  themeColor: '#166534',
  colorScheme: 'light',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="vi">
      <body className="flex min-h-dvh flex-col">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-md focus:bg-card focus:px-4 focus:py-2 focus:shadow-md focus:ring-2 focus:ring-ring"
        >
          Bỏ qua đến nội dung chính
        </a>
        <QueryProvider>
          <AuthProvider>{children}</AuthProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
