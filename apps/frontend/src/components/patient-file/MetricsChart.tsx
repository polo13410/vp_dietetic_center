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

import type { ChartPoint, ChartSeries } from '../../lib/measure-timeline';
import { BMI_CATEGORIES, EVENT_CATEGORIES, type LifeEvent, METRICS, toneColor } from '../../lib/patient-file';
import { cn, formatDate, formatLongDate, formatNumber } from '../../lib/utils';

const DAY = 86_400_000;
const SERIES: Record<ChartSeries, { label: string; unit: string }> = { ...METRICS, BMI: { label: 'IMC', unit: '' } };

/** The BMI categories as zones of the chart, cut to the shown range; a zone too thin for its name stays unnamed. */
function bmiZones([low, high]: [number, number]) {
  const categories = Object.values(BMI_CATEGORIES);
  return categories
    .map((c, i) => ({ ...c, y1: Math.max(c.from, low), y2: Math.min(categories[i + 1]?.from ?? Infinity, high) }))
    .filter((z) => z.y2 > z.y1)
    .map((z) => ({ ...z, named: z.y2 - z.y1 >= (high - low) * 0.12 }));
}

/**
 * One measurement over time (weight, BMI, height, or the extra measurements), with the patient's life
 * events drawn on it and listed underneath, so a change can be read against what was happening.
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
  types: ChartSeries[];
  /** Height of the chart (default h-64) */
  className?: string;
}) {
  const available = useMemo(() => {
    const present = new Set(measurements.map((m) => m.type));
    return types.filter((t) => present.has(t));
  }, [measurements, types]);
  const [selected, setSelected] = useState<ChartSeries | null>(null);
  const [hovered, setHovered] = useState<HoveredEvent | null>(null);
  const series = selected && available.includes(selected) ? selected : available[0];

  const data = useMemo(
    () =>
      measurements
        .filter((m) => m.type === series)
        .sort((a, b) => a.measuredAt.localeCompare(b.measuredAt))
        .map((m) => ({ t: new Date(m.measuredAt).getTime(), value: m.value })),
    [series, measurements],
  );

  if (!series) return null;

  const { unit, label } = SERIES[series];
  const values = data.map((d) => d.value);
  const pad = Math.max((Math.max(...values) - Math.min(...values)) * 0.2, 1);
  const domain: [number, number] = [Math.floor(Math.min(...values) - pad), Math.ceil(Math.max(...values) + pad)];
  const first = data[0].t;
  const last = data[data.length - 1].t;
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
              {SERIES[t].label}
            </button>
          ))}
        </div>
      )}

      <div className={cn('relative h-64 w-full', className)} role="img" aria-label={`Courbe : ${label}`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 12, right: 12, bottom: 0, left: -8 }}>
            {series === 'BMI' &&
              bmiZones(domain).map((z) => (
                <ReferenceArea
                  key={z.label}
                  y1={z.y1}
                  y2={z.y2}
                  fill={toneColor(z.tone, true)}
                  fillOpacity={1}
                  label={
                    z.named
                      ? { value: z.label, position: 'insideTopRight', fill: toneColor(z.tone), fontSize: 12 }
                      : undefined
                  }
                />
              ))}
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={[first - 7 * DAY, last + 7 * DAY]}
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
            <Tooltip
              labelFormatter={(t) => formatLongDate(new Date(Number(t)))}
              formatter={(v) => [`${formatNumber(Number(v), 1)} ${unit}`.trim(), label]}
              contentStyle={{ fontSize: 14, borderRadius: 8 }}
            />
            {shownEvents.map((e) => (
              <ReferenceLine
                key={e.id}
                x={new Date(e.date).getTime()}
                stroke="hsl(var(--info))"
                strokeDasharray="4 3"
                label={(props: { viewBox?: { x?: number; y?: number } }) => (
                  <EventMarker
                    x={props.viewBox?.x ?? 0}
                    y={props.viewBox?.y ?? 0}
                    event={e}
                    onShow={setHovered}
                    onHide={() => setHovered((h) => (h?.event.id === e.id ? null : h))}
                  />
                )}
              />
            ))}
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
        {data.map((d) => `${formatLongDate(new Date(d.t))} : ${formatNumber(d.value, 1)} ${unit}`.trim()).join(' ; ')}
      </p>
      {shownEvents.length > 0 && (
        <ul className="space-y-0.5 text-sm text-muted-foreground">
          {shownEvents.map((e) => (
            <li key={e.id}>
              <span className="text-info" aria-hidden>
                ◆
              </span>{' '}
              {formatLongDate(e.date, true)} · {e.title}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface HoveredEvent {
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

function EventTooltip({ event, x, y }: HoveredEvent) {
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
