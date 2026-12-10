import { Users } from 'lucide-react';

import type { AuditStats } from '../../lib/audit';
import { cn, formatLongDate } from '../../lib/utils';
import { Section } from '../shared/Section';

import type { Drill } from './AuditSurveillance';

const link =
  'rounded-sm text-left underline-offset-2 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** Who did what over the scope: a name narrows the dashboard to them, a network to it, a device opens the journal. */
export function UsersPanel({ users, drill }: { users: AuditStats['users']; drill: Drill }) {
  const max = Math.max(1, ...users.map((u) => u.accesses));
  const { user: chosen } = drill.scope;

  return (
    <Section icon={Users} title="Utilisateurs" description="Cliquez un nom ou un réseau pour filtrer" flush>
      {users.length === 0 ? (
        <p className="px-5 pb-5 text-base text-muted-foreground sm:px-6">Personne ne s’est connecté sur cette période</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-base">
            <thead>
              <tr className="border-y border-border bg-muted text-left text-sm text-muted-foreground">
                <th className="py-2 pl-5 pr-3 font-medium sm:pl-6">Nom</th>
                <th className="w-48 px-3 py-2 font-medium">Entrées</th>
                <th className="px-3 py-2 text-right font-medium">Dossiers</th>
                <th className="px-3 py-2 font-medium">Réseaux</th>
                <th className="px-3 py-2 font-medium">Appareils</th>
                <th className="py-2 pl-3 pr-5 font-medium sm:pr-6">Dernière connexion</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {users.map((u) => {
                const isChosen = chosen?.id === u.id;
                return (
                  <tr key={u.id} className={cn('align-top', isChosen && 'bg-muted/60')}>
                    <td className="py-3 pl-5 pr-3 sm:pl-6">
                      <button
                        type="button"
                        className={cn(link, 'font-medium')}
                        aria-pressed={isChosen}
                        onClick={() => drill.setUser(isChosen ? null : { id: u.id, name: u.name })}
                        aria-label={`Filtrer sur ${u.name}`}
                      >
                        {u.name}
                      </button>
                    </td>
                    <td className="px-3 py-3">
                      <div className="flex items-center gap-3">
                        <span className="w-10 text-right tabular-nums">{u.accesses.toLocaleString('fr-FR')}</span>
                        <span className="h-1.5 flex-1 rounded-full bg-muted" aria-hidden>
                          <span
                            className="block h-full rounded-full bg-[var(--series-1)]"
                            style={{ width: `${(u.accesses / max) * 100}%` }}
                          />
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">{u.patients}</td>
                    <td className="px-3 py-3 text-sm">
                      <ul className="space-y-1">
                        {u.networks.map((n) => (
                          <li key={n.network}>
                            <button
                              type="button"
                              className={cn(link, 'font-mono text-xs')}
                              onClick={() => drill.setNetwork({ network: n.network, ips: n.ips })}
                              title={`${n.accesses} entrées · ${n.ips.length} adresse${n.ips.length > 1 ? 's' : ''}`}
                            >
                              {n.network}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td className="px-3 py-3 text-sm">
                      <ul className="space-y-1">
                        {u.devices.map((d) => (
                          <li key={`${d.id}-${d.label}`}>
                            {d.id ? (
                              <button
                                type="button"
                                className={link}
                                onClick={() => drill.openJournal({ device: { type: 'enum', values: [d.id!] } })}
                                title={`${d.accesses} entrées, vu du ${formatLongDate(d.firstSeen, true)} au ${formatLongDate(d.lastSeen, true)} · ouvrir dans le journal`}
                              >
                                {d.label}
                              </button>
                            ) : (
                              <span className="text-muted-foreground">{d.label}</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td className="whitespace-nowrap py-3 pl-3 pr-5 text-sm text-muted-foreground sm:pr-6">
                      {u.lastLogin ? formatLongDate(u.lastLogin, true) : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Section>
  );
}
