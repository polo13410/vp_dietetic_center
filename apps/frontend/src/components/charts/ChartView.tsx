import type { ChartData } from '@vp/types';
import { useRef, useState } from 'react';

import { type ChartConfig, niceScale, seriesColor, timeLabel } from '../../lib/chart-config';
import { cn, formatNumber } from '../../lib/utils';
import { anchorOf, ChartTip, type TipAnchor, TipRow } from '../audit/ChartTip';

/** A value that can be added to the filter (a click on a bar), and whether it is. */
export interface Pick {
  toggle: (key: string) => void;
  active: (key: string) => boolean;
}

interface Props {
  data: ChartData;
  x: ChartConfig['x'];
  metric: string;
  /** Present when the X values, the breakdown values can filter */
  pick?: { x?: Pick; series?: Pick };
}

/** A value that can be picked: a real one, not « Autres » nor « Non renseigné » */
const pickable = (item: { key: string | null; other?: true }, pick?: Pick): item is { key: string } =>
  !!pick && item.key !== null && !item.other;

/**
 * A chart ready to draw: stacked columns on a time axis, ranked bars for a dimension (stacked by
 * the breakdown when there is one). A bar or a legend entry adds its value to the filter.
 */
export function ChartView({ data, x, metric, pick }: Props) {
  if (data.total === 0 && data.buckets.every((b) => b.total === 0)) {
    return <p className="text-base text-muted-foreground">Aucune donnée sur cette période</p>;
  }
  return (
    <>
      {data.series.length > 0 && <Legend series={data.series} pick={pick?.series} />}
      {'time' in x ? <Columns data={data} bucket={x.time} metric={metric} pick={pick?.series} pickX={pick?.x} /> : <Ranking data={data} metric={metric} pick={pick} />}
    </>
  );
}

function Legend({ series, pick }: { series: ChartData['series']; pick?: Pick }) {
  return (
    <ul className="mb-4 flex flex-wrap gap-2 text-sm" aria-label="Répartition">
      {series.map((s, i) => {
        const swatch = <span className="size-2.5 shrink-0 rounded-sm" style={{ background: seriesColor(i, s.other) }} aria-hidden />;
        return (
          <li key={`${s.key}-${i}`}>
            {pickable(s, pick) ? (
              <button
                type="button"
                aria-pressed={pick!.active(s.key!)}
                aria-label={`Filtrer sur ${s.label}`}
                onClick={() => pick!.toggle(s.key!)}
                className="flex h-8 items-center gap-2 rounded-md px-2 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted"
              >
                {swatch}
                {s.label}
              </button>
            ) : (
              <span className="flex h-8 items-center gap-2 px-2 text-muted-foreground">
                {swatch}
                {s.label}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const columns0 = (data: ChartData) => data.buckets.flatMap((b) => (b.key === null ? [] : [b.key]));

/** The parts of a bucket, by breakdown value (one part without a breakdown). */
const partsOf = (data: ChartData, i: number) =>
  data.series.length
    ? data.series.map((s, j) => ({ key: s.key, other: s.other, label: s.label, value: s.values[i], color: seriesColor(j, s.other) }))
    : [{ key: null, other: undefined, label: '', value: data.buckets[i].total, color: seriesColor(0) }];

function Columns({
  data,
  bucket,
  metric,
  pick: seriesPick,
  pickX,
}: {
  data: ChartData;
  bucket: Extract<ChartConfig['x'], { time: unknown }>['time'];
  metric: string;
  pick?: Pick;
  /** A click on a column picks its step (a day): the breakdown is then picked in the legend */
  pickX?: Pick;
}) {
  const pick = pickX ? undefined : seriesPick;
  const anyX = !!pickX && columns0(data).some((key) => pickX.active(key));
  const [tip, setTip] = useState<{ i: number; anchor: TipAnchor | null } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const columns = data.buckets.map((b, i) => {
    const parts = partsOf(data, i);
    return { ...b, parts, height: parts.reduce((a, p) => a + p.value, 0) };
  });
  // Distinct counts do not add up: the stack can be taller than the total
  const ticks = niceScale(Math.max(0, ...columns.map((c) => c.height)));
  const top = ticks[ticks.length - 1] || 1;
  const every = Math.max(1, Math.ceil(columns.length / 6));
  const hovered = tip && columns[tip.i];

  return (
    <div className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-2">
      <div className="relative h-56 font-mono text-xs tabular-nums text-muted-foreground" aria-hidden>
        {ticks.map((t) => (
          <span key={t} className="absolute right-0 translate-y-1/2" style={{ bottom: `${(t / top) * 100}%` }}>
            {formatNumber(t, 1)}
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
        <div className="absolute inset-0 flex items-end gap-px" role={pickX ? 'group' : 'list'} aria-label={`${metric} ${bucket === 'hour' ? 'par heure' : `par ${bucket === 'day' ? 'jour' : bucket === 'week' ? 'semaine' : 'mois'}`}`}>
          {columns.map((c, i) => {
            const Column = pickX ? 'button' : 'div';
            return (
            <Column
              key={c.key}
              {...(pickX
                ? { type: 'button' as const, 'aria-pressed': pickX.active(c.key!), onClick: () => pickX.toggle(c.key!) }
                : { role: 'listitem' })}
              // An empty step is not a stop for the keyboard (up to 400 of them)
              tabIndex={c.total ? 0 : -1}
              aria-label={`${timeLabel(bucket, c.key!, true)} : ${formatNumber(c.total, 1)} ${metric.toLowerCase()}${
                data.series.length && c.total ? ` — ${c.parts.filter((p) => p.value).map((p) => `${p.label} ${formatNumber(p.value, 1)}`).join(', ')}` : ''
              }`}
              onMouseEnter={(e) => setTip({ i, anchor: anchorOf(e.currentTarget.lastElementChild ?? e.currentTarget, box.current) })}
              onFocus={(e) => setTip({ i, anchor: anchorOf(e.currentTarget, box.current) })}
              onBlur={() => setTip(null)}
              className={cn(
                'flex h-full min-w-0 flex-1 flex-col-reverse items-center rounded-t-[3px] hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                anyX && !pickX!.active(c.key!) && 'opacity-35',
              )}
            >
              {c.parts.map((p, j) =>
                p.value ? (
                  <span
                    key={j}
                    onClick={pickable(p, pick) ? () => pick!.toggle(p.key!) : undefined}
                    className={cn(
                      'block w-full max-w-12 shrink-0 border-t border-card last:rounded-t-[3px]',
                      pickable(p, pick) && 'cursor-pointer',
                      pick && pickable(p, pick) && data.series.some((s) => pickable(s, pick) && pick.active(s.key!)) && !pick.active(p.key!) && 'opacity-35',
                    )}
                    style={{ height: `${(p.value / top) * 100}%`, background: p.color }}
                  />
                ) : null,
              )}
            </Column>
            );
          })}
        </div>
        <ChartTip anchor={tip?.anchor ?? null}>
          {hovered && (
            <>
              <p className="font-medium first-letter:uppercase">{timeLabel(bucket, hovered.key!, true)}</p>
              <p className="mb-1.5 text-muted-foreground tabular-nums">
                {formatNumber(hovered.total, 1)} {metric.toLowerCase()}
              </p>
              {data.series.length > 0 &&
                hovered.parts.filter((p) => p.value).map((p) => <TipRow key={`${p.key}-${p.label}`} color={p.color} label={p.label} value={formatNumber(p.value, 1)} />)}
              {(pickX || (pick && data.series.length > 0)) && (
                <p className="mt-1.5 border-t pt-1.5 text-xs text-muted-foreground">
                  {pickX ? (pickX.active(hovered.key!) ? 'Cliquez pour revenir à la période' : 'Cliquez pour filtrer sur ce jour') : 'Cliquez sur une couleur pour filtrer'}
                </p>
              )}
            </>
          )}
        </ChartTip>
      </div>
      <span />
      <div className="relative mt-2 flex h-4 gap-px font-mono text-xs text-muted-foreground" aria-hidden>
        {columns.map((c, i) => (
          <span key={c.key} className="relative min-w-0 flex-1">
            {(i % every === 0 || i === columns.length - 1) && (columns.length - 1 - i >= every / 2 || i === columns.length - 1) && (
              <span className={cn('absolute top-0 whitespace-nowrap', i === columns.length - 1 ? 'right-0' : 'left-1/2 -translate-x-1/2')}>
                {timeLabel(bucket, c.key!)}
              </span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}

function Ranking({ data, metric, pick }: { data: ChartData; metric: string; pick?: Props['pick'] }) {
  const rows = data.buckets.map((b, i) => ({ ...b, parts: partsOf(data, i) }));
  const max = Math.max(1, ...rows.map((r) => (data.series.length ? r.parts.reduce((a, p) => a + p.value, 0) : r.total)));

  return (
    <ol className="space-y-3">
      {rows.map((r, i) => (
        <li key={`${r.key}-${i}`}>
          <div className="flex items-baseline justify-between gap-3">
            {pickable(r, pick?.x) ? (
              <button
                type="button"
                className="min-w-0 truncate rounded-sm text-left text-sm underline-offset-2 transition-colors hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:font-semibold"
                aria-pressed={pick!.x!.active(r.key)}
                onClick={() => pick!.x!.toggle(r.key)}
                aria-label={`Filtrer sur ${r.label}`}
              >
                {r.label}
              </button>
            ) : (
              <span className="min-w-0 truncate text-sm text-muted-foreground">{r.label}</span>
            )}
            <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
              {formatNumber(r.total, 1)} {metric.toLowerCase()}
            </span>
          </div>
          <span
            className="mt-1.5 flex h-1.5 gap-px overflow-hidden rounded-full bg-muted"
            role="img"
            aria-label={
              data.series.length
                ? r.parts.filter((p) => p.value).map((p) => `${p.label} ${formatNumber(p.value, 1)}`).join(', ')
                : `${r.label} ${formatNumber(r.total, 1)}`
            }
          >
            {r.parts.map((p, j) =>
              p.value ? (
                <span
                  key={j}
                  title={data.series.length ? `${p.label} : ${formatNumber(p.value, 1)}` : undefined}
                  onClick={pickable(p, pick?.series) ? () => pick!.series!.toggle(p.key!) : undefined}
                  className={cn('block h-full', pickable(p, pick?.series) && 'cursor-pointer')}
                  style={{ width: `${(p.value / max) * 100}%`, background: p.color }}
                />
              ) : null,
            )}
          </span>
        </li>
      ))}
    </ol>
  );
}
