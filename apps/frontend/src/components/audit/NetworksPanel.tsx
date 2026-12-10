import { Network } from 'lucide-react';

import type { AuditStats } from '../../lib/audit';
import { formatLongDate } from '../../lib/utils';
import { Section } from '../shared/Section';
import { StatusBadge } from '../shared/StatusBadge';
import { Button } from '../ui/button';

import type { OpenJournal } from './AuditSurveillance';

/**
 * The networks used over the period (an IPv6 box changes its address daily: its /64 stays),
 * with who used them; a network never seen before is marked.
 */
export function NetworksPanel({ networks, openJournal }: { networks: AuditStats['networks']; openJournal: OpenJournal }) {
  return (
    <Section icon={Network} title="Réseaux" flush>
      {networks.length === 0 ? (
        <p className="px-5 pb-5 text-base text-muted-foreground sm:px-6">Aucun réseau sur cette période</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-base">
            <thead>
              <tr className="border-y border-border bg-muted text-left text-sm text-muted-foreground">
                <th className="py-2 pl-5 pr-3 font-medium">Réseau</th>
                <th className="px-3 py-2 font-medium">Utilisateurs</th>
                <th className="px-3 py-2 text-right font-medium">Entrées</th>
                <th className="py-2 pl-3 pr-5 font-medium">Vu la 1re fois</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {networks.map((n) => (
                <tr key={n.network}>
                  <td className="py-2 pl-3 pr-3">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="font-mono text-xs"
                      onClick={() => openJournal({ ipAddress: { type: 'enum', values: n.ips } })}
                      aria-label={`Voir les accès depuis le réseau ${n.network}`}
                    >
                      {n.network}
                    </Button>
                    {n.isNew && <StatusBadge status="new" label="Nouveau" tone="warning" className="ml-1" />}
                  </td>
                  <td className="px-3 py-2 text-sm">{n.users.map((u) => u.name).join(', ')}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{n.accesses}</td>
                  <td className="whitespace-nowrap py-2 pl-3 pr-5 text-sm text-muted-foreground">
                    {formatLongDate(n.firstSeen, true)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
