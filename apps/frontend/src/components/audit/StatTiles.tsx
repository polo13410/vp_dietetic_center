import type { AuditAction, AuditStats } from '../../lib/audit';

import type { Drill } from './AuditSurveillance';

const TILES: { key: keyof AuditStats['totals']; label: string; actions?: AuditAction[] }[] = [
  { key: 'accesses', label: 'Accès' },
  { key: 'patients', label: 'Dossiers distincts', actions: ['READ', 'EXPORT'] },
  { key: 'exports', label: 'Téléchargements', actions: ['EXPORT'] },
  { key: 'logins', label: 'Connexions', actions: ['LOGIN'] },
  { key: 'failedLogins', label: 'Codes refusés', actions: ['LOGIN_FAILED'] },
];

const signed = (delta: number) => `${delta > 0 ? '+' : delta < 0 ? '−' : ''}${Math.abs(delta)} %`;

/**
 * The figures of the scope, each against the previous period of the same length; a figure opens
 * the journal on the entries it counts.
 */
export function StatTiles({ totals, days, drill }: { totals: AuditStats['totals']; days: number; drill: Drill }) {
  const versus = days === 1 ? 'vs la veille' : `vs les ${days} jours précédents`;
  return (
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
      {TILES.map(({ key, label, actions }) => {
        const { value, previous, delta } = totals[key];
        // More refused codes is the one rise that needs a look
        const alarming = key === 'failedLogins' && value > 0 && (delta === null || delta > 0);
        return (
          <button
            key={key}
            type="button"
            onClick={() => drill.openJournal(actions ? { action: { type: 'enum', values: actions } } : {})}
            className="flex flex-col items-start rounded-xl border bg-card p-5 text-left shadow-sm transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            title={`Voir ces entrées dans le journal (période précédente : ${previous.toLocaleString('fr-FR')})`}
          >
            <span className="block text-sm text-muted-foreground">{label}</span>
            <span className="mt-1 block text-3xl font-semibold tabular-nums">{value.toLocaleString('fr-FR')}</span>
            <span className="mt-1 block text-sm tabular-nums text-muted-foreground">
              {/* No ratio from zero: the previous figure says it better */}
              {delta === null ? (
                previous.toLocaleString('fr-FR')
              ) : (
                <span className={alarming ? 'font-medium text-destructive' : undefined}>{signed(delta)}</span>
              )}
            </span>
            <span className="block text-xs text-muted-foreground">{versus}</span>
          </button>
        );
      })}
    </div>
  );
}
