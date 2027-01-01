import { Badge } from '@/components/ui/badge';
import { type Booking, BookingStatus } from './bookings-api';

type BadgeVariant = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

/**
 * What the customer should read for a booking. A PENDING_DEPOSIT booking whose hold already ended
 * no longer holds the court, but it is not EXPIRED until the server says so (the expiry job, or a
 * new booking of the slot): until then it reads "hết giờ giữ chỗ, đang chờ hệ thống xác nhận", and
 * the page asks the server again until the status changes (M7).
 */
export function bookingStateOf(booking: Pick<Booking, 'status' | 'holdActive'>): {
  label: string;
  variant: BadgeVariant;
} {
  switch (booking.status) {
    case BookingStatus.PendingDeposit:
      return booking.holdActive
        ? { label: 'Đang giữ chỗ, chờ đặt cọc', variant: 'warning' }
        : { label: 'Hết giờ giữ chỗ, đang chờ xác nhận', variant: 'neutral' };
    case BookingStatus.Confirmed:
      return { label: 'Đã xác nhận', variant: 'success' };
    case BookingStatus.CheckedIn:
      return { label: 'Đang chơi', variant: 'info' };
    case BookingStatus.Completed:
      return { label: 'Đã hoàn thành', variant: 'neutral' };
    case BookingStatus.Cancelled:
      return { label: 'Đã hủy', variant: 'danger' };
    case BookingStatus.Expired:
      return { label: 'Hết hạn giữ chỗ', variant: 'neutral' };
    case BookingStatus.NoShow:
      return { label: 'Vắng mặt', variant: 'danger' };
  }
}

/** The hold ran out but the server has not written EXPIRED yet: worth asking again soon. */
export function awaitsExpiry(booking: Pick<Booking, 'status' | 'holdActive'>): boolean {
  return booking.status === BookingStatus.PendingDeposit && !booking.holdActive;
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
