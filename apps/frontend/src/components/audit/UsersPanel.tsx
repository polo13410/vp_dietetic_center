import { Users } from 'lucide-react';

import type { AuditStats } from '../../lib/audit';
import { valuesFor } from '../../lib/audit-filters';
import { cn, formatLongDate } from '../../lib/utils';
import { Section } from '../shared/Section';
import { cell, headCell, tableHead } from '../shared/table/rhythm';

import type { Drill } from './AuditSurveillance';

const link =
  'rounded-sm text-left underline-offset-2 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

/** Who did what over the scope: a name, a network or a device adds to the filters (again: takes it out). */
export function UsersPanel({ users, drill }: { users: AuditStats['users']; drill: Drill }) {
  const max = Math.max(1, ...users.map((u) => u.accesses));
  const picked = (key: 'user' | 'ipAddress' | 'device', value: string) => valuesFor(drill.filters, key).includes(value);

  return (
    <Section icon={Users} title="Utilisateurs" description="Cliquez un nom ou un réseau pour filtrer" flush>
      {users.length === 0 ? (
        <p className="px-5 pb-5 text-base text-muted-foreground sm:px-6">Personne ne s’est connecté sur cette période</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-base">
            <thead className={tableHead}>
              <tr className="border-y border-border">
                <th className={headCell}>Nom</th>
                <th className={cn(headCell, 'w-48')}>Entrées</th>
                <th className={cn(headCell, 'text-right')}>Dossiers</th>
                <th className={headCell}>Réseaux</th>
                <th className={headCell}>Appareils</th>
                <th className={headCell}>Dernière connexion</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {users.map((u) => {
                const isChosen = picked('user', u.id);
                return (
                  <tr key={u.id} className={cn(isChosen && 'bg-muted/60')}>
                    <td className={cell}>
                      <button
                        type="button"
                        className={cn(link, 'font-medium')}
                        aria-pressed={isChosen}
                        onClick={() => drill.toggle('user', u.id)}
                        aria-label={`Filtrer sur ${u.name}`}
                      >
                        {u.name}
                      </button>
                    </td>
                    <td className={cell}>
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
                    <td className={cn(cell, 'text-right tabular-nums')}>{u.patients}</td>
                    <td className={cell}>
                      <ul>
                        {u.networks.map((n) => (
                          <li key={n.network}>
                            <button
                              type="button"
                              className={cn(link, 'font-mono text-xs/6')}
                              aria-pressed={picked('ipAddress', n.network)}
                              onClick={() => drill.toggle('ipAddress', n.network)}
                              title={`${n.accesses} entrées · ${n.ips.length} adresse${n.ips.length > 1 ? 's' : ''}`}
                            >
                              {n.network}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </td>
                    <td className={cell}>
                      <ul>
                        {u.devices.map((d) => (
                          <li key={`${d.id}-${d.label}`}>
                            {d.id ? (
                              <button
                                type="button"
                                className={link}
                                aria-pressed={picked('device', d.id)}
                                onClick={() => drill.toggle('device', d.id!)}
                                title={`${d.accesses} entrées, vu du ${formatLongDate(d.firstSeen, true)} au ${formatLongDate(d.lastSeen, true)}`}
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
                    <td className={cn(cell, 'whitespace-nowrap text-muted-foreground')}>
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
