import type { Column } from '../../lib/audit';
import type { Filters } from '../../lib/table';

// Placeholder: the surveillance tab is built in the next task
export function AuditSurveillance(_props: { openJournal: (f: Filters<Column>) => void }) {
  return <p className="text-muted-foreground">Surveillance</p>;
}
