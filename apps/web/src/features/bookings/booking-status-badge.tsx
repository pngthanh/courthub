import { Badge } from '@/components/ui/badge';
import { type Booking, BookingStatus } from './bookings-api';

type BadgeVariant = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

/**
 * What the customer should read for a booking. A PENDING_DEPOSIT booking whose hold already ended
 * is shown as ended even before the expiry job writes EXPIRED: it no longer holds the court.
 */
export function bookingStateOf(booking: Pick<Booking, 'status' | 'holdActive'>): {
  label: string;
  variant: BadgeVariant;
} {
  switch (booking.status) {
    case BookingStatus.PendingDeposit:
      return booking.holdActive
        ? { label: 'Đang giữ chỗ, chờ đặt cọc', variant: 'warning' }
        : { label: 'Hết thời gian giữ chỗ', variant: 'neutral' };
    case BookingStatus.Confirmed:
      return { label: 'Đã xác nhận', variant: 'success' };
    case BookingStatus.CheckedIn:
      return { label: 'Đang chơi', variant: 'info' };
    case BookingStatus.Completed:
      return { label: 'Đã hoàn thành', variant: 'neutral' };
    case BookingStatus.Cancelled:
      return { label: 'Đã hủy', variant: 'danger' };
    case BookingStatus.Expired:
      return { label: 'Hết thời gian giữ chỗ', variant: 'neutral' };
    case BookingStatus.NoShow:
      return { label: 'Vắng mặt', variant: 'danger' };
  }
}

export function BookingStatusBadge({
  booking,
}: {
  booking: Pick<Booking, 'status' | 'holdActive'>;
}) {
  const { label, variant } = bookingStateOf(booking);
  return (
    <Badge variant={variant} data-testid="booking-status">
      {label}
    </Badge>
  );
}
