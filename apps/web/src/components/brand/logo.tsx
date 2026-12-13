import { cn } from '@/lib/utils';

/** The CourtHub mark: a badminton court seen from above, on the brand green. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      className={cn('size-8', className)}
      aria-hidden="true"
      focusable="false"
    >
      <rect width="32" height="32" rx="8" className="fill-primary" />
      <g fill="none" stroke="white" strokeWidth="1.75" strokeLinejoin="round">
        <rect x="8" y="6" width="16" height="20" rx="1" />
        <path d="M8 16h16" />
        <path d="M16 6v7.5M16 18.5V26" />
        <path d="M8 12.5h16M8 19.5h16" strokeOpacity="0.55" />
      </g>
    </svg>
  );
}

/** Mark and product name together; the name is real text so screen readers read "CourtHub". */
export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <LogoMark />
      <span className="text-lg font-semibold tracking-tight text-foreground">CourtHub</span>
    </span>
  );
}
