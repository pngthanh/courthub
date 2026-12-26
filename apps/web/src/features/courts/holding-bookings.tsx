import { CalendarX2 } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { formatTimeRange } from '@/lib/format';
import { HOLDING_STATUS_LABEL, type HoldingBookings } from './courts-api';

/** Bookings that hold a court: why deactivating it or closing it for maintenance was refused. */
export function HoldingBookingList({
  title,
  explanation,
  holding,
  testId,
}: {
  title: string;
  explanation: string;
  holding: HoldingBookings;
  testId?: string;
}) {
  const hidden = holding.total - holding.bookings.length;
  return (
    <Alert variant="danger" role="alert" data-testid={testId}>
      <CalendarX2 aria-hidden="true" />
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        <p>{explanation}</p>
        {holding.bookings.length > 0 && (
          <ul className="mt-2 grid w-full gap-2">
            {holding.bookings.map((booking) => (
              <li
                key={booking.id}
                className="grid gap-1 rounded-md border border-destructive/20 bg-card px-3 py-2 text-foreground sm:grid-cols-[7rem_1fr_auto] sm:items-center sm:gap-3"
              >
                <span className="font-mono text-sm font-semibold">{booking.code}</span>
                <span className="text-sm">
                  {booking.courtName} · {formatTimeRange(booking.startAt, booking.endAt)}
                </span>
                <Badge variant="neutral">
                  {HOLDING_STATUS_LABEL[booking.status] ?? booking.status}
                </Badge>
              </li>
            ))}
          </ul>
        )}
        {hidden > 0 && <p>Và {hidden} lịch khác.</p>}
      </AlertDescription>
    </Alert>
  );
}
