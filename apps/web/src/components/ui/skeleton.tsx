import type * as React from 'react';
import { cn } from '@/lib/utils';

// Based on the shadcn/ui Skeleton (MIT licence, see THIRD_PARTY_NOTICES.md).
// Purely decorative: the surrounding element announces the loading state to screen readers.
function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="skeleton"
      aria-hidden="true"
      className={cn('animate-pulse rounded-md bg-muted', className)}
      {...props}
    />
  );
}

export { Skeleton };
