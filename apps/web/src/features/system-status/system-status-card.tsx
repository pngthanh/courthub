'use client';

import {
  CircleCheck,
  Database,
  type LucideIcon,
  MonitorSmartphone,
  RefreshCw,
  Server,
  TriangleAlert,
} from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { getErrorMessage } from '@/lib/api/error-messages';
import { formatDuration, formatTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import { type ComponentState, deriveSystemStatus, type SystemStatus } from './system-health';
import { useSystemHealth } from './use-system-health';

const STATE_BADGE: Record<
  ComponentState,
  { label: string; variant: 'success' | 'warning' | 'danger' | 'neutral' }
> = {
  operational: { label: 'Hoạt động', variant: 'success' },
  degraded: { label: 'Gặp sự cố', variant: 'warning' },
  down: { label: 'Không phản hồi', variant: 'danger' },
  unknown: { label: 'Chưa xác định', variant: 'neutral' },
};

const OVERALL_TEXT_CLASS: Record<SystemStatus['overall'], string> = {
  operational: 'text-success-subtle-foreground',
  degraded: 'text-warning-subtle-foreground',
  down: 'text-danger-subtle-foreground',
};

const OVERALL_SUMMARY: Record<SystemStatus['overall'], string> = {
  operational: 'Tất cả thành phần đang hoạt động bình thường.',
  degraded: 'Một số thành phần đang gặp sự cố.',
  down: 'Không kết nối được tới API của CourtHub.',
};

interface StatusRowProps {
  icon: LucideIcon;
  name: string;
  state: ComponentState;
  detail?: string;
}

function StatusRow({ icon: Icon, name, state, detail }: StatusRowProps) {
  const badge = STATE_BADGE[state];
  return (
    <li className="flex items-center gap-3 py-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-medium">{name}</p>
        {detail !== undefined && <p className="text-sm text-muted-foreground">{detail}</p>}
      </div>
      <Badge variant={badge.variant}>{badge.label}</Badge>
    </li>
  );
}

function StatusSkeleton() {
  return (
    <div>
      <p className="sr-only">Đang kiểm tra trạng thái hệ thống…</p>
      <Skeleton className="mb-4 h-5 w-2/3" />
      {[0, 1, 2].map((row) => (
        <div key={row} className="flex items-center gap-3 py-3">
          <Skeleton className="size-9" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-3 w-1/2" />
          </div>
          <Skeleton className="h-5 w-20" />
        </div>
      ))}
    </div>
  );
}

function StatusDetails({ status }: { status: SystemStatus }) {
  const healthy = status.overall === 'operational';
  return (
    <div className="space-y-4">
      <p className={cn('flex items-center gap-2 font-medium', OVERALL_TEXT_CLASS[status.overall])}>
        {healthy ? (
          <CircleCheck className="size-5" aria-hidden="true" />
        ) : (
          <TriangleAlert className="size-5" aria-hidden="true" />
        )}
        {OVERALL_SUMMARY[status.overall]}
      </p>

      <ul className="divide-y" aria-label="Các thành phần hệ thống">
        <StatusRow
          icon={MonitorSmartphone}
          name="Giao diện web"
          state="operational"
          detail="Next.js"
        />
        <StatusRow
          icon={Server}
          name="API"
          state={status.api}
          detail={
            status.apiUptimeSeconds === undefined
              ? undefined
              : `Đã chạy ${formatDuration(status.apiUptimeSeconds)}`
          }
        />
        <StatusRow
          icon={Database}
          name="Cơ sở dữ liệu"
          state={status.database}
          detail={
            status.databaseLatencyMs === undefined
              ? 'PostgreSQL'
              : `PostgreSQL · độ trễ ${status.databaseLatencyMs} ms`
          }
        />
      </ul>

      {status.errorCode !== undefined && (
        <Alert variant={status.overall === 'down' ? 'danger' : 'warning'}>
          <TriangleAlert aria-hidden="true" />
          <AlertTitle>{getErrorMessage(status.errorCode)}</AlertTitle>
          {status.requestId !== undefined && (
            <AlertDescription>
              <span>
                Mã tham chiếu khi báo lỗi: <code className="font-mono">{status.requestId}</code>
              </span>
            </AlertDescription>
          )}
        </Alert>
      )}
    </div>
  );
}

/** Shows whether the web app, the API and PostgreSQL can talk to each other. */
export function SystemStatusCard() {
  const { data, error, isPending, isFetching, refetch, dataUpdatedAt, errorUpdatedAt } =
    useSystemHealth();
  const lastCheckedAt = Math.max(dataUpdatedAt, errorUpdatedAt);

  return (
    <Card aria-labelledby="system-status-title">
      <CardHeader>
        <CardTitle id="system-status-title">Trạng thái hệ thống</CardTitle>
        <CardDescription>Kết nối giữa giao diện web, API và cơ sở dữ liệu.</CardDescription>
        <CardAction>
          <Button variant="outline" size="sm" onClick={() => void refetch()} disabled={isFetching}>
            <RefreshCw className={cn(isFetching && 'animate-spin')} aria-hidden="true" />
            {isFetching ? 'Đang kiểm tra…' : 'Kiểm tra lại'}
          </Button>
        </CardAction>
      </CardHeader>

      <CardContent aria-live="polite" aria-busy={isPending}>
        {isPending ? (
          <StatusSkeleton />
        ) : (
          <StatusDetails status={deriveSystemStatus(data, error)} />
        )}
      </CardContent>

      {!isPending && lastCheckedAt > 0 && (
        <CardFooter className="border-t text-sm text-muted-foreground">
          Kiểm tra lần cuối lúc {formatTime(lastCheckedAt)} · tự động làm mới mỗi 30 giây
        </CardFooter>
      )}
    </Card>
  );
}
