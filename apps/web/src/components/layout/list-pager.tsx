import { ChevronLeft, ChevronRight } from 'lucide-react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';

/** Previous / next page links of a list whose page is kept in the address. */
export function ListPager({
  page,
  totalPages,
  hrefFor,
}: {
  page: number;
  totalPages: number;
  hrefFor: (page: number) => string;
}) {
  if (totalPages <= 1 && page === 1) {
    return null;
  }
  const previous = page > 1;
  const next = page < totalPages;

  return (
    <nav aria-label="Phân trang" className="flex items-center justify-between gap-3">
      {previous ? (
        <Button variant="outline" size="sm" asChild>
          {/* From a page beyond the last one, straight back to the last one. */}
          <Link href={hrefFor(Math.min(page - 1, Math.max(totalPages, 1)))} rel="prev">
            <ChevronLeft aria-hidden="true" />
            Trang trước
          </Link>
        </Button>
      ) : (
        <Button variant="outline" size="sm" disabled>
          <ChevronLeft aria-hidden="true" />
          Trang trước
        </Button>
      )}
      <p className="text-sm text-muted-foreground" aria-current="page">
        Trang {page} / {Math.max(totalPages, 1)}
      </p>
      {next ? (
        <Button variant="outline" size="sm" asChild>
          <Link href={hrefFor(page + 1)} rel="next">
            Trang sau
            <ChevronRight aria-hidden="true" />
          </Link>
        </Button>
      ) : (
        <Button variant="outline" size="sm" disabled>
          Trang sau
          <ChevronRight aria-hidden="true" />
        </Button>
      )}
    </nav>
  );
}
