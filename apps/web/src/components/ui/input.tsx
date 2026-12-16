import type * as React from 'react';
import { cn } from '@/lib/utils';

// Based on the shadcn/ui Input (MIT licence, see THIRD_PARTY_NOTICES.md), using CourtHub tokens.
// h-10 keeps touch targets at 40 px; text-base on phones stops iOS from zooming into the field.
function Input({ className, type, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'flex h-10 w-full min-w-0 rounded-md border border-input bg-card px-3 py-2 text-base shadow-xs sm:text-sm',
        'placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground',
        'transition-[color,box-shadow] outline-none',
        'focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40',
        'disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-70',
        'aria-invalid:border-destructive aria-invalid:ring-destructive/25 aria-invalid:focus-visible:ring-destructive/40',
        'read-only:bg-muted read-only:text-muted-foreground',
        className,
      )}
      {...props}
    />
  );
}

export { Input };
