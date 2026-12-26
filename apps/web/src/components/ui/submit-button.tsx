import { Loader2 } from 'lucide-react';
import type * as React from 'react';
import { Button } from '@/components/ui/button';

/**
 * Submit button with a busy state: disabled while the request runs (no double submit), with a
 * spinner and a text that says what is happening.
 */
export function SubmitButton({
  pending,
  pendingLabel,
  children,
  ...props
}: React.ComponentProps<typeof Button> & { pending: boolean; pendingLabel: string }) {
  return (
    // `disabled` comes after the spread props: a caller's `disabled={false}` must not re-enable
    // the button while the request runs.
    <Button type="submit" {...props} disabled={pending || props.disabled} aria-disabled={pending}>
      {pending && <Loader2 className="animate-spin" aria-hidden="true" />}
      {pending ? pendingLabel : children}
    </Button>
  );
}
