import { Clock } from 'lucide-react';

import { Section } from '../shared/Section';

const WEEKDAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

/**
 * When people work: weekday × hour (Paris), one hue from light to dark. An access at 3 h stands
 * out at once. The journal has no hour filter, so a cell opens the journal on the period.
 */
export function HourHeatmap({ heatmap, onOpen }: { heatmap: number[]; onOpen: () => void }) {
  const max = Math.max(0, ...heatmap);

  return (
    <Section icon={Clock} title="Heures d’activité" description="Accès par jour de la semaine et par heure">
      <div className="overflow-x-auto">
        <div className="grid min-w-[480px] grid-cols-[3rem_repeat(24,minmax(0,1fr))] gap-0.5 text-xs text-muted-foreground">
          <span />
          {Array.from({ length: 24 }, (_, h) => (
            <span key={h} className="text-center tabular-nums">
              {h % 3 === 0 ? h : ''}
            </span>
          ))}
          {WEEKDAYS.map((day, d) => (
            <Row key={day} day={day} cells={heatmap.slice(d * 24, d * 24 + 24)} max={max} onOpen={onOpen} />
          ))}
        </div>
      </div>
    </Section>
  );
}

function Row({ day, cells, max, onOpen }: { day: string; cells: number[]; max: number; onOpen: () => void }) {
  return (
    <>
      <span className="self-center capitalize">{day.slice(0, 3)}</span>
      {cells.map((n, h) =>
        n ? (
          <button
            key={h}
            type="button"
            className="aspect-square rounded-[3px] hover:ring-2 hover:ring-ring focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring"
            // Sequential: one hue, more ink for more accesses (at least 15 % so a single access shows)
            style={{ background: `color-mix(in srgb, var(--series-1) ${15 + Math.round((n / max) * 85)}%, transparent)` }}
            aria-label={`${day} ${h} h : ${n} accès`}
            title={`${day} ${h} h : ${n} accès`}
            onClick={onOpen}
          />
        ) : (
          <span key={h} className="aspect-square rounded-[3px] bg-muted" aria-hidden />
        ),
      )}
    </>
  );
}
