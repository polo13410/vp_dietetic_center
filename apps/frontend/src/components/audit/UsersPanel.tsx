import { Users } from 'lucide-react';

import type { AuditStats } from '../../lib/audit';
import { formatLongDate } from '../../lib/utils';
import { Section } from '../shared/Section';
import { Button } from '../ui/button';

import type { OpenJournal } from './AuditSurveillance';

/** Who did what over the period, with the devices each one used. */
export function UsersPanel({ users, openJournal }: { users: AuditStats['users']; openJournal: OpenJournal }) {
  return (
    <Section icon={Users} title="Utilisateurs" flush>
      {users.length === 0 ? (
        <p className="px-5 pb-5 text-base text-muted-foreground sm:px-6">Personne ne s’est connecté sur cette période</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-base">
            <thead>
              <tr className="border-y border-border bg-muted text-left text-sm text-muted-foreground">
                <th className="py-2 pl-5 pr-3 font-medium">Nom</th>
                <th className="px-3 py-2 text-right font-medium">Entrées</th>
                <th className="px-3 py-2 text-right font-medium">Dossiers</th>
                <th className="px-3 py-2 text-right font-medium">Réseaux</th>
                <th className="px-3 py-2 font-medium">Appareils</th>
                <th className="py-2 pl-3 pr-5 font-medium">Dernière connexion</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="py-2 pl-3 pr-3">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => openJournal({ user: { type: 'enum', values: [u.id] } })}
                      aria-label={`Voir les accès de ${u.name}`}
                    >
                      {u.name}
                    </Button>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">{u.accesses}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{u.patients}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{u.networks.length}</td>
                  <td className="px-3 py-2 text-sm">
                    <ul className="space-y-0.5">
                      {u.devices.map((d) => (
                        <li key={`${d.id}-${d.label}`}>
                          {d.id ? (
                            <button
                              type="button"
                              className="underline-offset-2 hover:underline"
                              onClick={() => openJournal({ device: { type: 'enum', values: [d.id!] } })}
                              title={`Vu du ${formatLongDate(d.firstSeen, true)} au ${formatLongDate(d.lastSeen, true)}`}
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
                  <td className="whitespace-nowrap py-2 pl-3 pr-5 text-sm text-muted-foreground">
                    {u.lastLogin ? formatLongDate(u.lastLogin, true) : '—'}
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
