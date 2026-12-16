import { CircleAlert, CircleCheck } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';

/**
 * The message of a whole form: an API error (role="alert", announced at once) or a success note
 * (role="status", announced politely). Nothing is rendered without a message.
 */
export function FormAlert({
  message,
  variant = 'danger',
}: {
  message: string | undefined;
  variant?: 'danger' | 'success';
}) {
  if (message === undefined) {
    return null;
  }
  const Icon = variant === 'danger' ? CircleAlert : CircleCheck;
  return (
    <Alert variant={variant} role={variant === 'danger' ? 'alert' : 'status'}>
      <Icon aria-hidden="true" />
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}
