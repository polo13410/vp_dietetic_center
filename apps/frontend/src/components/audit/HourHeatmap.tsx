import { Clock } from 'lucide-react';
import { useRef, useState } from 'react';

import type { AuditStats } from '../../lib/audit';
import { cn } from '../../lib/utils';
import { Section } from '../shared/Section';

import type { Drill } from './AuditSurveillance';
import { anchorOf, ChartTip, type TipAnchor } from './ChartTip';

const WEEKDAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
/** Five shades of one hue: a single access still shows, the busiest hour is full ink */
const SHADES = [20, 40, 60, 80, 100];
const shade = (n: number, max: number) =>
  `color-mix(in srgb, var(--series-1) ${SHADES[Math.min(SHADES.length - 1, Math.floor((n / max) * SHADES.length))]}%, transparent)`;

const weekdayOf = (day: string) => (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
const dayLabel = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', timeZone: 'UTC' });
const fullDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const parisHour = () =>
  Number(new Date().toLocaleString('fr-FR', { hour: 'numeric', hour12: false, timeZone: 'Europe/Paris' }));
const fmt = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 });

interface Row {
  key: string;
  label: string;
  /** Said in the tip and to screen readers */
  name: string;
  /** The date, when the row is one day (a period of 7 days or fewer) */
  day: string | null;
  /** Days of the period this row adds up */
  occurrences: number;
  totals: number[];
}

/**
 * The rows, oldest first, so the last one is the period's last day (today, usually). Up to 7 days
 * each weekday is one date; beyond, a row is a weekday and its cells the average per day, so the
 * shades read the same on 7, 30 or 90 days.
 */
export function heatmapRows(heatmap: number[], days: string[]): Row[] {
  if (days.length === 0) return [];
  if (days.length <= 7)
    return days.map((day) => {
      const w = weekdayOf(day);
      return { key: day, label: dayLabel(day), name: fullDay(day), day, occurrences: 1, totals: heatmap.slice(w * 24, w * 24 + 24) };
    });
  const last = weekdayOf(days[days.length - 1]);
  return Array.from({ length: 7 }, (_, i) => {
    const w = (last + 1 + i) % 7;
    return {
      key: WEEKDAYS[w],
      label: WEEKDAYS[w].slice(0, 3) + '.',
      name: `les ${WEEKDAYS[w]}s`,
      day: null,
      occurrences: days.filter((d) => weekdayOf(d) === w).length,
      totals: heatmap.slice(w * 24, w * 24 + 24),
    };
  });
}

/**
 * When people work: day × hour (Paris). An access at 3 h stands out at once. When the rows are
 * dates, a cell narrows the dashboard to its day (the journal has no hour filter).
 */
export function HourHeatmap({
  heatmap,
  perDay,
  today,
  drill,
}: {
  heatmap: number[];
  perDay: AuditStats['perDay'];
  today: string;
  drill: Drill;
}) {
  const [tip, setTip] = useState<{ row: Row; hour: number; anchor: TipAnchor | null } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const rows = heatmapRows(
    heatmap,
    perDay.map((d) => d.day),
  );
  const average = rows.some((r) => !r.day);
  const value = (r: Row, h: number) => (r.occurrences ? r.totals[h] / r.occurrences : 0);
  const max = Math.max(0, ...rows.flatMap((r) => r.totals.map((_, h) => value(r, h))));
  const now = parisHour();
  const selected = drill.scope.day;

  const show = (row: Row, hour: number, el: Element) => setTip({ row, hour, anchor: anchorOf(el, box.current) });

  return (
    <Section
      icon={Clock}
      title="Heures d’activité"
      description={average ? 'Moyenne par jour, selon le jour de la semaine et l’heure' : 'Accès par jour et par heure'}
    >
      <div className="overflow-x-auto">
        <div ref={box} className="relative min-w-[480px]" onMouseLeave={() => setTip(null)}>
          <div className="grid grid-cols-[3.5rem_repeat(24,minmax(0,1fr))] gap-0.5 text-xs text-muted-foreground">
            <span />
            {Array.from({ length: 24 }, (_, h) => (
              <span key={h} className="h-5 text-center font-mono tabular-nums">
                {h % 3 === 0 ? h : ''}
              </span>
            ))}
            {rows.map((row) => {
              const isSelected = row.day !== null && row.day === selected;
              return (
                <div key={row.key} className="contents">
                  <span
                    className={cn(
                      'flex h-6 items-center pr-2 capitalize tabular-nums',
                      isSelected && 'font-medium text-foreground',
                      row.day === today && 'text-foreground',
                    )}
                  >
                    {row.label}
                  </span>
                  {row.totals.map((_, h) => {
                    const n = value(row, h);
                    const future = row.day === today && h > now;
                    const label = `${row.name} ${h} h : ${average ? `${fmt(n)} accès en moyenne` : `${n} accès`}`;
                    const cell = cn(
                      'h-6 rounded-[3px]',
                      selected && row.day !== selected && 'opacity-35',
                      isSelected && 'ring-1 ring-foreground/40',
                    );
                    if (future)
                      return <span key={h} className={cn(cell, 'border border-dashed border-border')} aria-hidden />;
                    if (!n)
                      return (
                        <span
                          key={h}
                          className={cn(cell, 'bg-muted')}
                          onMouseEnter={(e) => show(row, h, e.currentTarget)}
                          aria-hidden
                        />
                      );
                    const style = { background: shade(n, max) };
                    return row.day ? (
                      <button
                        key={h}
                        type="button"
                        className={cn(cell, 'transition-shadow hover:ring-2 hover:ring-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring')}
                        style={style}
                        aria-label={label}
                        onMouseEnter={(e) => show(row, h, e.currentTarget)}
                        onFocus={(e) => show(row, h, e.currentTarget)}
                        onBlur={() => setTip(null)}
                        onClick={() => drill.setDay(isSelected ? null : row.day)}
                      />
                    ) : (
                      <span
                        key={h}
                        role="img"
                        className={cn(cell, 'hover:ring-2 hover:ring-ring')}
                        style={style}
                        aria-label={label}
                        onMouseEnter={(e) => show(row, h, e.currentTarget)}
                      />
                    );
                  })}
                </div>
              );
            })}
          </div>

          <div className="mt-3 flex items-center justify-end gap-2 text-xs text-muted-foreground" aria-hidden>
            <span>Moins</span>
            {SHADES.map((s) => (
              <span
                key={s}
                className="size-3 rounded-[3px]"
                style={{ background: `color-mix(in srgb, var(--series-1) ${s}%, transparent)` }}
              />
            ))}
            <span>Plus</span>
            <span className="ml-2 font-mono tabular-nums">max {fmt(max)}/h</span>
          </div>

          <ChartTip anchor={tip?.anchor ?? null}>
            {tip && (
              <>
                <p className="font-medium first-letter:uppercase">
                  {tip.row.name}, {tip.hour} h – {tip.hour + 1} h
                </p>
                {average ? (
                  <>
                    <p className="tabular-nums">{fmt(value(tip.row, tip.hour))} accès par jour en moyenne</p>
                    <p className="text-muted-foreground tabular-nums">
                      {tip.row.totals[tip.hour]} au total sur {tip.row.occurrences} {tip.row.key}
                      {tip.row.occurrences > 1 ? 's' : ''}
                    </p>
                  </>
                ) : (
                  <>
                    <p className="tabular-nums">{tip.row.totals[tip.hour]} accès</p>
                    {tip.row.totals[tip.hour] > 0 && (
                      <p className="mt-1.5 border-t pt-1.5 text-xs text-muted-foreground">
                        {tip.row.day === selected ? 'Cliquez pour revenir à la période' : 'Cliquez pour filtrer sur ce jour'}
                      </p>
                    )}
                  </>
                )}
              </>
            )}
          </ChartTip>
        </div>
      </div>
    </Section>
  );
}
