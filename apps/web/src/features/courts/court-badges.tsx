import { Badge } from '@/components/ui/badge';
import { COURT_STATUS_LABEL, CourtStatus } from './courts-api';

export function CourtStatusBadge({ status }: { status: CourtStatus }) {
  return (
    <Badge variant={status === CourtStatus.Active ? 'success' : 'neutral'}>
      {COURT_STATUS_LABEL[status]}
    </Badge>
  );
}
