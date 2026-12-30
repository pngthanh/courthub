import type { QuoteSegment } from '@/features/pricing/quote-api';
import { formatMoney } from '@/lib/money';
import { minuteLabel, minuteOfVietnamDay } from '@/lib/vietnam-time';

/** One row per price band of the slot: the band's times, its price per hour and its amount. */
export function PriceTable({
  date,
  segments,
}: {
  date: string;
  segments: readonly QuoteSegment[];
}) {
  return (
    <div className="overflow-x-auto rounded-md border">
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Chi tiết giá theo khung giờ</caption>
        <thead className="border-b bg-muted/60 text-muted-foreground">
          <tr>
            <th scope="col" className="px-2 py-2 sm:px-3 font-medium">
              Khung giờ
            </th>
            <th scope="col" className="px-2 py-2 sm:px-3 text-right font-medium">
              Đơn giá/giờ
            </th>
            <th scope="col" className="px-2 py-2 sm:px-3 text-right font-medium">
              Thành tiền
            </th>
          </tr>
        </thead>
        <tbody>
          {segments.map((segment) => (
            <tr key={segment.startAt} className="border-b last:border-b-0" data-price-segment="">
              <td className="px-2 py-2 sm:px-3 whitespace-nowrap tabular-nums">
                {minuteLabel(minuteOfVietnamDay(segment.startAt, date))}–
                {minuteLabel(minuteOfVietnamDay(segment.endAt, date))}
              </td>
              <td className="px-2 py-2 sm:px-3 text-right whitespace-nowrap tabular-nums">
                {formatMoney(segment.pricePerHour)}
              </td>
              <td className="px-2 py-2 sm:px-3 text-right whitespace-nowrap tabular-nums">
                {formatMoney(segment.amount)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
