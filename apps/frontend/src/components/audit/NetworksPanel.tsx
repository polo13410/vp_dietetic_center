import { Network } from 'lucide-react';

import type { AuditStats } from '../../lib/audit';
import { valuesFor } from '../../lib/audit-filters';
import { cn, formatLongDate } from '../../lib/utils';
import { Section } from '../shared/Section';
import { StatusBadge } from '../shared/StatusBadge';

import type { Drill } from './AuditSurveillance';

const link =
  'rounded-sm text-left underline-offset-2 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/**
 * The networks used over the scope (an IPv6 box changes its address daily: its /64 stays), with
 * who used them; a network never seen before is marked. A network or a name adds to the filters.
 */
export function NetworksPanel({ networks, drill }: { networks: AuditStats['networks']; drill: Drill }) {

  return (
    <Section icon={Network} title="Réseaux" flush>
      {networks.length === 0 ? (
        <p className="px-5 pb-5 text-base text-muted-foreground sm:px-6">Aucun réseau sur cette période</p>
      ) : (
        <ul className="divide-y divide-border border-t border-border">
          {networks.map((n) => {
            const isChosen = valuesFor(drill.filters, 'ipAddress').includes(n.network);
            return (
              <li key={n.network} className={cn('flex items-start gap-3 px-5 py-3 sm:px-6', isChosen && 'bg-muted/60')}>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className={cn(link, 'font-mono text-sm')}
                      aria-pressed={isChosen}
                      onClick={() => drill.toggle('ipAddress', n.network)}
                      aria-label={`Filtrer sur le réseau ${n.network}`}
                      title={n.ips.join(', ')}
                    >
                      {n.network}
                    </button>
                    {n.isNew && <StatusBadge status="new" label="Nouveau" tone="warning" />}
                  </div>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {n.users.map((u, i) => (
                      <span key={u.id}>
                        {i > 0 && ', '}
                        <button
                          type="button"
                          className={link}
                          aria-pressed={valuesFor(drill.filters, 'user').includes(u.id)}
                          onClick={() => drill.toggle('user', u.id)}
                        >
                          {u.name}
                        </button>
                      </span>
                    ))}
                    {' · vu la 1re fois le '}
                    {formatLongDate(n.firstSeen, true)}
                  </p>
                </div>
                <span className="pt-0.5 text-sm tabular-nums text-muted-foreground">
                  {n.accesses.toLocaleString('fr-FR')} entrées
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
