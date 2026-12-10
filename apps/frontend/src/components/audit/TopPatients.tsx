import { FolderOpen } from 'lucide-react';

import type { AuditStats } from '../../lib/audit';
import { Section } from '../shared/Section';
import { Button } from '../ui/button';

import type { OpenJournal } from './AuditSurveillance';

/** The files opened most often, as references only: the admin never sees who the patient is. */
export function TopPatients({ patients, openJournal }: { patients: AuditStats['topPatients']; openJournal: OpenJournal }) {
  return (
    <Section icon={FolderOpen} title="Dossiers les plus consultés">
      {patients.length === 0 ? (
        <p className="text-base text-muted-foreground">Aucun dossier consulté sur cette période</p>
      ) : (
        <ol className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
          {patients.map((p) => (
            <li key={p.patientId} className="flex items-center justify-between gap-2 rounded-lg border px-3 py-2">
              <Button
                variant="ghost"
                size="sm"
                className="font-mono"
                onClick={() => openJournal({ patientId: { type: 'text', value: p.patientId } })}
                aria-label={`Voir les accès au dossier ${p.ref}`}
              >
                {p.ref}
              </Button>
              <span className="text-sm tabular-nums text-muted-foreground">
                {p.accesses} · {p.users} pers.
              </span>
            </li>
          ))}
        </ol>
      )}
    </Section>
  );
}
