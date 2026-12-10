import { BarChart3 } from 'lucide-react';
import { useRef, useState } from 'react';

import { type AuditAction, type AuditStats, parisDay } from '../../lib/audit';
import { cn } from '../../lib/utils';
import { Section } from '../shared/Section';

import type { Drill } from './AuditSurveillance';
import { anchorOf, ChartTip, type TipAnchor, TipRow } from './ChartTip';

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
const fullDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const shortDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** A round top for the axis and its steps (1, 2 or 5 × 10ⁿ), four steps at most. */
export function niceScale(max: number): number[] {
  if (max <= 0) return [0];
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  const top = Math.max(step, Math.ceil(max / step) * step);
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
}

/**
 * Entries per day, stacked by kind, on a scale. A day narrows the dashboard to it (again: back to
 * the period); a kind in the legend can be set aside to read the others.
 */
export function ActivityChart({ perDay, drill }: { perDay: AuditStats['perDay']; drill: Drill }) {
  const [off, setOff] = useState<Set<number>>(new Set());
  const [tip, setTip] = useState<{ i: number; anchor: TipAnchor | null } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const selected = drill.scope.day;
  const today = parisDay(new Date());

  const days = perDay.map(({ day, counts }) => {
    const parts = GROUPS.map((g) => g.actions.reduce((sum, a) => sum + (counts[a] ?? 0), 0));
    const shown = parts.map((n, i) => (off.has(i) ? 0 : n));
    return { day, parts, shown, total: shown.reduce((a, b) => a + b, 0) };
  });
  const sum = days.reduce((a, d) => a + d.total, 0);
  const ticks = niceScale(Math.max(0, ...days.map((d) => d.total)));
  const top = ticks[ticks.length - 1];
  // About six dates under the axis, whatever the period
  const every = Math.max(1, Math.ceil(days.length / 6));
  const toggle = (i: number) =>
    setOff((s) => {
      const next = new Set(s);
      if (!next.delete(i)) next.add(i);
      return next;
    });
  const hovered = tip && days[tip.i];

  return (
    <Section
      icon={BarChart3}
      title="Activité par jour"
      description={
        days.length > 0 && `${sum.toLocaleString('fr-FR')} entrées · ${(sum / days.length).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} par jour en moyenne`
      }
    >
      {days.every((d) => d.parts.every((n) => n === 0)) ? (
        <p className="text-base text-muted-foreground">Aucun accès sur cette période</p>
      ) : (
        <>
          <ul className="mb-4 flex flex-wrap gap-2 text-sm" aria-label="Types d’entrées affichés">
            {GROUPS.map((g, i) => (
              <li key={g.label}>
                <button
                  type="button"
                  aria-pressed={!off.has(i)}
                  onClick={() => toggle(i)}
                  className={cn(
                    'flex h-8 items-center gap-2 rounded-md px-2 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    off.has(i) && 'text-muted-foreground line-through',
                  )}
                >
                  <span
                    className="size-2.5 rounded-sm"
                    style={{ background: off.has(i) ? 'var(--muted)' : g.color }}
                    aria-hidden
                  />
                  {g.label}
                </button>
              </li>
            ))}
          </ul>

          <div className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-2">
            {/* Axis: figures on the gridlines */}
            <div className="relative h-56 font-mono text-xs tabular-nums text-muted-foreground" aria-hidden>
              {ticks.map((t) => (
                <span key={t} className="absolute right-0 translate-y-1/2" style={{ bottom: `${(t / top) * 100}%` }}>
                  {t}
                </span>
              ))}
            </div>
            <div ref={box} className="relative h-56" onMouseLeave={() => setTip(null)}>
              {ticks.map((t) => (
                <span
                  key={t}
                  className={cn('absolute inset-x-0 border-t', t === 0 ? 'border-border' : 'border-dashed border-border/60')}
                  style={{ bottom: `${(t / top) * 100}%` }}
                  aria-hidden
                />
              ))}
              <div className="absolute inset-0 flex items-end gap-px">
                {days.map((d, i) => {
                  const isSelected = selected === d.day;
                  return (
                    <button
                      key={d.day}
                      type="button"
                      aria-pressed={isSelected}
                      aria-label={`${d.total} accès du ${longDay(d.day)} : ${breakdown(d.parts)}`}
                      // A day without access is not a stop for the keyboard (up to 366 days)
                      tabIndex={d.total ? undefined : -1}
                      onClick={() => drill.setDay(isSelected ? null : d.day)}
                      onMouseEnter={(e) => setTip({ i, anchor: anchorOf(e.currentTarget.lastElementChild ?? e.currentTarget, box.current) })}
                      onFocus={(e) => setTip({ i, anchor: anchorOf(e.currentTarget, box.current) })}
                      onBlur={() => setTip(null)}
                      className={cn(
                        'flex h-full min-w-0 flex-1 flex-col-reverse items-center rounded-t-[3px] transition-opacity hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        selected && !isSelected && 'opacity-35',
                      )}
                    >
                      {/* Bottom-up in GROUPS order; the last segment carries the rounded top */}
                      {d.shown.map((n, g) =>
                        n ? (
                          <span
                            key={g}
                            className="block w-full max-w-12 shrink-0 border-t border-card last:rounded-t-[3px]"
                            style={{ height: `${(n / top) * 100}%`, background: GROUPS[g].color }}
                          />
                        ) : null,
                      )}
                    </button>
                  );
                })}
              </div>
              <ChartTip anchor={tip?.anchor ?? null}>
                {hovered && (
                  <>
                    <p className="font-medium first-letter:uppercase">{fullDay(hovered.day)}</p>
                    <p className="mb-1.5 text-muted-foreground tabular-nums">
                      {hovered.parts.reduce((a, b) => a + b, 0).toLocaleString('fr-FR')} entrées
                    </p>
                    {GROUPS.map((g, i) => (
                      <TipRow key={g.label} color={g.color} label={g.label} value={hovered.parts[i]} />
                    ))}
                    <p className="mt-1.5 border-t pt-1.5 text-xs text-muted-foreground">
                      {selected === hovered.day ? 'Cliquez pour revenir à la période' : 'Cliquez pour filtrer sur ce jour'}
                    </p>
                  </>
                )}
              </ChartTip>
            </div>
            <span />
            <div className="relative mt-2 flex h-4 gap-px font-mono text-xs text-muted-foreground" aria-hidden>
              {days.map((d, i) => (
                <span key={d.day} className="relative min-w-0 flex-1">
                  {(i % every === 0 || i === days.length - 1) && (days.length - 1 - i >= every / 2 || i === days.length - 1) && (
                    <span className={cn('absolute top-0 whitespace-nowrap', i === days.length - 1 ? 'right-0' : 'left-1/2 -translate-x-1/2')}>
                      {d.day === today ? 'auj.' : shortDay(d.day)}
                    </span>
                  )}
                </span>
              ))}
            </div>
          </div>
        </>
      )}
    </Section>
  );
}
