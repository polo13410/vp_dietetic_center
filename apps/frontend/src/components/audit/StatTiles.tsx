import type { AuditStats } from '../../lib/audit';

const TILES: { key: keyof AuditStats['totals']; label: string }[] = [
  { key: 'accesses', label: 'Accès' },
  { key: 'patients', label: 'Dossiers distincts' },
  { key: 'exports', label: 'Téléchargements' },
  { key: 'logins', label: 'Connexions' },
  { key: 'failedLogins', label: 'Codes refusés' },
];

/** The period's figures, each against the previous period of the same length. */
export function StatTiles({ totals }: { totals: AuditStats['totals'] }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
      {TILES.map(({ key, label }) => {
        const { value, delta } = totals[key];
        return (
          <div key={key} className="rounded-xl border bg-card p-4 shadow-sm">
            <p className="text-sm text-muted-foreground">{label}</p>
            <p className="mt-1 text-3xl font-semibold tabular-nums">{value.toLocaleString('fr-FR')}</p>
            <p className="mt-1 text-sm tabular-nums text-muted-foreground" title="Par rapport à la période précédente">
              {delta === null ? '—' : `${delta > 0 ? '+' : delta < 0 ? '−' : ''}${Math.abs(delta)} %`}
              <span className="sr-only"> par rapport à la période précédente</span>
            </p>
          </div>
        );
      })}
    </div>
  );
}
