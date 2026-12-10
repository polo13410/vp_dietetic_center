import { BarChart3 } from 'lucide-react';

import type { AuditAction, AuditStats } from '../../lib/audit';
import { Section } from '../shared/Section';

import type { OpenJournal } from './AuditSurveillance';

/** Seven actions are too many hues: four groups an admin reads at a glance. */
const GROUPS: { label: string; actions: AuditAction[]; color: string }[] = [
  { label: 'Consultations', actions: ['READ'], color: 'var(--series-1)' },
  { label: 'Modifications', actions: ['CREATE', 'UPDATE', 'DELETE'], color: 'var(--series-2)' },
  { label: 'Téléchargements', actions: ['EXPORT'], color: 'var(--series-3)' },
  { label: 'Connexions', actions: ['LOGIN', 'LOGOUT', 'LOGIN_FAILED'], color: 'var(--series-4)' },
];

const breakdown = (parts: number[]) => GROUPS.map((g, i) => `${g.label.toLowerCase()} ${parts[i]}`).join(', ');

export const longDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' });

/** Entries per day, stacked by kind; a day opens the journal on that day. */
export function ActivityChart({ perDay, openJournal }: { perDay: AuditStats['perDay']; openJournal: OpenJournal }) {
  const days = perDay.map(({ day, counts }) => {
    const parts = GROUPS.map((g) => g.actions.reduce((sum, a) => sum + (counts[a] ?? 0), 0));
    return { day, parts, total: parts.reduce((a, b) => a + b, 0) };
  });
  const max = Math.max(0, ...days.map((d) => d.total));

  return (
    <Section icon={BarChart3} title="Activité par jour">
      {max === 0 ? (
        <p className="text-base text-muted-foreground">Aucun accès sur cette période</p>
      ) : (
        <>
          <ul className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
            {GROUPS.map((g) => (
              <li key={g.label} className="flex items-center gap-1.5">
                <span className="size-2.5 rounded-sm" style={{ background: g.color }} aria-hidden />
                {g.label}
              </li>
            ))}
          </ul>
          <div className="flex h-48 items-end gap-0.5 border-b border-border">
            {days.map((d) => (
              <button
                key={d.day}
                type="button"
                className="group flex h-full min-w-0 flex-1 flex-col justify-end rounded-t-sm hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
                aria-label={`${d.total} accès du ${longDay(d.day)} : ${breakdown(d.parts)}`}
                title={`${longDay(d.day)} : ${breakdown(d.parts)}`}
                // A day without access is not a stop for the keyboard (up to 366 days)
                tabIndex={d.total ? undefined : -1}
                onClick={() => openJournal({ createdAt: { type: 'date', from: d.day, to: d.day } })}
              >
                {/* Top group first, so the stack reads bottom-up in GROUPS order */}
                {[...GROUPS.keys()].reverse().map((i) =>
                  d.parts[i] ? (
                    <span
                      key={i}
                      className="block w-full border-t-2 border-card first:rounded-t-[4px]"
                      style={{ height: `${(d.parts[i] / max) * 100}%`, background: GROUPS[i].color }}
                    />
                  ) : null,
                )}
              </button>
            ))}
          </div>
          <div className="mt-1 flex justify-between text-xs tabular-nums text-muted-foreground">
            <span>{longDay(days[0].day)}</span>
            <span>max {max} / jour</span>
            <span>{longDay(days[days.length - 1].day)}</span>
          </div>
        </>
      )}
    </Section>
  );
}
