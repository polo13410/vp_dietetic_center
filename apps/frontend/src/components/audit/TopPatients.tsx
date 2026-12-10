import { FolderOpen } from 'lucide-react';

import type { AuditStats } from '../../lib/audit';
import { valuesFor } from '../../lib/audit-filters';
import { Section } from '../shared/Section';

import type { Drill } from './AuditSurveillance';

/**
 * The files opened most often over the scope, as references only: the admin never sees who the
 * patient is. A reference narrows the dashboard to that file (again: back).
 */
export function TopPatients({ patients, drill }: { patients: AuditStats['topPatients']; drill: Drill }) {
  const max = Math.max(1, ...patients.map((p) => p.accesses));

  return (
    <Section icon={FolderOpen} title="Dossiers les plus consultés">
      {patients.length === 0 ? (
        <p className="text-base text-muted-foreground">Aucun dossier consulté sur cette période</p>
      ) : (
        <ol className="space-y-3">
          {patients.map((p) => (
            <li key={p.patientId}>
              <div className="flex items-baseline justify-between gap-3">
                <button
                  type="button"
                  className="rounded-sm font-mono text-sm underline-offset-2 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  aria-pressed={valuesFor(drill.filters, 'patientId').includes(p.patientId)}
                  onClick={() => drill.toggle('patientId', p.patientId)}
                  aria-label={`Filtrer sur le dossier ${p.ref}`}
                >
                  {p.ref}
                </button>
                <span className="text-sm tabular-nums text-muted-foreground">
                  {p.accesses} accès · {p.users} utilisateur{p.users > 1 ? 's' : ''}
                </span>
              </div>
              <span className="mt-1.5 block h-1.5 rounded-full bg-muted" aria-hidden>
                <span
                  className="block h-full rounded-full bg-[var(--series-1)]"
                  style={{ width: `${(p.accesses / max) * 100}%` }}
                />
              </span>
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}
