import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import { type ChartPoint, heightRuns } from '../../lib/measure-timeline';
import { BMI_CATEGORIES, EVENT_CATEGORIES, type LifeEvent, METRICS, type MetricType, toneColor } from '../../lib/patient-file';
import { cn, formatDate, formatLongDate, formatNumber } from '../../lib/utils';

const DAY = 86_400_000;
/** The BMI categories as zones of the chart (in BMI), cut to the shown range; a zone too thin for its name stays unnamed. */
function bmiZones([low, high]: [number, number]) {
  const categories = Object.values(BMI_CATEGORIES);
  return categories
    .map((c, i) => ({ ...c, y1: Math.max(c.from, low), y2: Math.min(categories[i + 1]?.from ?? Infinity, high) }))
    .filter((z) => z.y2 > z.y1)
    .map((z) => ({ ...z, named: z.y2 - z.y1 >= (high - low) * 0.12 }));
}

/** Whole BMI values to mark on the right axis, every 1 or 2 points so they stay readable. */
function bmiTicks([low, high]: [number, number]) {
  const step = high - low > 10 ? 2 : 1;
  const ticks: number[] = [];
  for (let v = Math.ceil(low / step) * step; v <= high; v += step) ticks.push(v);
  return ticks;
}

/**
 * One measurement over time (weight, height, or the extra measurements), with the patient's life
 * events drawn on it and listed underneath, so a change can be read against what was happening.
 * On an adult's weight curve the BMI zones are drawn in kg, each stretch with the height its
 * weighings' BMI was computed with (the latest measured on or before that day), so a zone matches
 * the BMI badge of the list. With one height for the whole curve, a BMI axis is also drawn on the
 * right. Hovering a weighing gives its BMI and the height used.
 */
export function MetricsChart({
  measurements,
  events = [],
  types,
  className,
}: {
  measurements: ChartPoint[];
  events?: LifeEvent[];
  /** The measurements that can be shown; a choice appears when there are several */
  types: MetricType[];
  /** Height of the chart (default h-64) */
  className?: string;
}) {
  const available = useMemo(() => {
    const present = new Set(measurements.map((m) => m.type));
    return types.filter((t) => present.has(t));
  }, [measurements, types]);
  const [selected, setSelected] = useState<MetricType | null>(null);
  const [hovered, setHovered] = useState<HoveredEvent | null>(null);
  const series = selected && available.includes(selected) ? selected : available[0];

  const data = useMemo(
    () =>
      measurements
        .filter((m) => m.type === series)
        .sort((a, b) => a.measuredAt.localeCompare(b.measuredAt))
        .map((m) => ({
          t: new Date(m.measuredAt).getTime(),
          value: m.value,
          bmi: m.figures?.bmi?.value ?? null,
          height: m.figures?.height ?? null,
          adult: m.figures ? !m.figures.minor : false,
        })),
    [series, measurements],
  );

  if (!series) return null;

  const { unit, label } = METRICS[series];
  const values = data.map((d) => d.value);
  const pad = Math.max((Math.max(...values) - Math.min(...values)) * 0.2, 1);
  const domain: [number, number] = [Math.floor(Math.min(...values) - pad), Math.ceil(Math.max(...values) + pad)];
  const first = data[0].t;
  const last = data[data.length - 1].t;
  const xDomain: [number, number] = [first - 7 * DAY, last + 7 * DAY];
  const runs =
    series === 'WEIGHT'
      ? heightRuns(data.map((d) => ({ t: d.t, heightCm: d.adult ? (d.height?.value ?? null) : null })), ...xDomain)
      : [];
  // The BMI axis only holds when the whole curve has one height
  const single = runs.length === 1 && runs[0].from === xDomain[0] && runs[0].to === xDomain[1] ? runs[0] : null;
  const squared = single ? (single.heightCm / 100) ** 2 : null;
  const bmiDomain: [number, number] | null = squared ? [domain[0] / squared, domain[1] / squared] : null;
  const describe = (d: (typeof data)[number]) =>
    `${formatNumber(d.value, 1)} ${unit}`.trim() +
    (d.bmi && d.height
      ? ` · IMC ${formatNumber(d.bmi)} · taille ${formatNumber(d.height.value)} cm` +
        (d.height.measuredAt.slice(0, 10) === new Date(d.t).toISOString().slice(0, 10)
          ? ''
          : ` (mesurée le ${formatDate(new Date(d.height.measuredAt), 'dd/MM/yyyy')})`)
      : '');
  const shownEvents = events.filter((e) => {
    const t = new Date(e.date).getTime();
    return t >= first - 30 * DAY && t <= last + 30 * DAY;
  });

  return (
    <div className="space-y-2">
      {available.length > 1 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Mesure affichée">
          {available.map((t) => (
            <button
              key={t}
              type="button"
              aria-pressed={t === series}
              onClick={() => setSelected(t)}
              className={cn(
                'min-h-11 rounded-full border px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                t === series
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-input bg-card text-foreground hover:bg-accent',
              )}
            >
              {METRICS[t].label}
            </button>
          ))}
        </div>
      )}

      <div
        className={cn('relative h-64 w-full', className)}
        role="img"
        aria-label={`Courbe : ${label}${runs.length > 0 ? ', avec l’IMC' : ''}`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 12, right: squared ? 0 : 12, bottom: 0, left: -8 }}>
            {runs.flatMap((run, r) => {
              const sq = (run.heightCm / 100) ** 2;
              return bmiZones([domain[0] / sq, domain[1] / sq]).map((z) => (
                <ReferenceArea
                  key={`${r}-${z.label}`}
                  x1={run.from}
                  x2={run.to}
                  y1={z.y1 * sq}
                  y2={z.y2 * sq}
                  // Converted to kg, a bound can pass the axis by a rounding error: clip it rather than drop the zone
                  ifOverflow="hidden"
                  fill={toneColor(z.tone, true)}
                  fillOpacity={1}
                  // Named once, on the latest stretch
                  label={
                    z.named && r === runs.length - 1
                      ? { value: z.label, position: 'insideTopRight', fill: toneColor(z.tone), fontSize: 12 }
                      : undefined
                  }
                />
              ));
            })}
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={xDomain}
              // Over a long history (weights entered from years before) the year matters more than the day
              tickFormatter={(t) => formatDate(new Date(t), last - first > 300 * DAY ? 'MM/yyyy' : 'dd/MM')}
              tick={{ fontSize: 13, fill: 'hsl(var(--muted-foreground))' }}
              stroke="hsl(var(--border))"
            />
            <YAxis
              domain={domain}
              tick={{ fontSize: 13, fill: 'hsl(var(--muted-foreground))' }}
              stroke="hsl(var(--border))"
              width={44}
            />
            {bmiDomain && (
              <YAxis
                yAxisId="bmi"
                orientation="right"
                domain={bmiDomain}
                allowDataOverflow
                ticks={bmiTicks(bmiDomain)}
                tickFormatter={(v) => formatNumber(Number(v), 0)}
                label={{ value: 'IMC', angle: 90, position: 'insideRight', fontSize: 12, fill: 'hsl(var(--muted-foreground))' }}
                tick={{ fontSize: 13, fill: 'hsl(var(--muted-foreground))' }}
                stroke="hsl(var(--border))"
                width={44}
              />
            )}
            <Tooltip
              labelFormatter={(t) => formatLongDate(new Date(Number(t)))}
              formatter={(_v, _name, item) => [describe(item.payload as (typeof data)[number]), label]}
              contentStyle={{ fontSize: 14, borderRadius: 8 }}
            />
            {eventLines(
              shownEvents.map((e) => ({ event: e, x: new Date(e.date).getTime() })),
              setHovered,
            )}
            <Line
              type="monotone"
              dataKey="value"
              stroke="hsl(var(--primary))"
              strokeWidth={2.5}
              dot={{ r: 4, fill: 'hsl(var(--primary))' }}
              activeDot={{ r: 6 }}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
        {hovered && <EventTooltip {...hovered} />}
      </div>

      {/* Values and events in words too: nothing is only readable on hover */}
      <p className="sr-only">
        {data.map((d) => `${formatLongDate(new Date(d.t))} : ${describe(d)}`).join(' ; ')}
      </p>
      <EventList events={shownEvents} />
    </div>
  );
}

/**
 * The life events as dashed lines across a chart, each with a ◆ that shows what happened on hover
 * or focus. Elements, not a component: the chart reads its children directly.
 */
export function eventLines(
  events: { event: LifeEvent; x: number }[],
  setHovered: React.Dispatch<React.SetStateAction<HoveredEvent | null>>,
) {
  return events.map(({ event, x }) => (
    <ReferenceLine
      key={event.id}
      x={x}
      stroke="hsl(var(--info))"
      strokeDasharray="4 3"
      label={(props: { viewBox?: { x?: number; y?: number } }) => (
        <EventMarker
          x={props.viewBox?.x ?? 0}
          y={props.viewBox?.y ?? 0}
          event={event}
          onShow={setHovered}
          onHide={() => setHovered((h) => (h?.event.id === event.id ? null : h))}
        />
      )}
    />
  ));
}

/** The life events of a chart in words, under it. */
export function EventList({ events }: { events: LifeEvent[] }) {
  if (events.length === 0) return null;
  return (
    <ul className="space-y-0.5 text-sm text-muted-foreground">
      {events.map((e) => (
        <li key={e.id}>
          <span className="text-info" aria-hidden>
            ◆
          </span>{' '}
          {formatLongDate(e.date, true)} · {e.title}
        </li>
      ))}
    </ul>
  );
}

export interface HoveredEvent {
  event: LifeEvent;
  x: number;
  y: number;
}

/** The ◆ above a life event's line: hovering or focusing it shows what happened. */
function EventMarker({
  x,
  y,
  event,
  onShow,
  onHide,
}: {
  x: number;
  y: number;
  event: LifeEvent;
  onShow: (hovered: HoveredEvent) => void;
  onHide: () => void;
}) {
  const show = () => onShow({ event, x, y });
  return (
    <g
      tabIndex={0}
      className="cursor-help outline-none"
      onMouseEnter={show}
      onMouseLeave={onHide}
      onFocus={show}
      onBlur={onHide}
    >
      {/* A larger invisible target than the glyph, easier to hover */}
      <rect x={x - 10} y={y - 18} width={20} height={20} fill="transparent" />
      <text x={x} y={y - 4} textAnchor="middle" fill="hsl(var(--info))" fontSize={12}>
        ◆
      </text>
    </g>
  );
}

export function EventTooltip({ event, x, y }: HoveredEvent) {
  return (
    <div
      role="tooltip"
      className="pointer-events-none absolute z-10 w-max max-w-[16rem] -translate-x-1/2 rounded-lg border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md"
      // Centred on the marker, but kept inside the chart near its edges
      style={{ left: `clamp(8rem, ${x}px, calc(100% - 8rem))`, top: y + 6 }}
    >
      <p className="font-medium text-info">
        {formatLongDate(event.date, true)}
        {event.category && ` · ${EVENT_CATEGORIES[event.category]}`}
      </p>
      <p className="whitespace-pre-line">{event.title}</p>
    </div>
  );
}
