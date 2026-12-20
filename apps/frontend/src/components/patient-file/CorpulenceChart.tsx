import { useState } from 'react';
import { Area, CartesianGrid, ComposedChart, Line, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import {
  type CorpulenceChartData,
  formatMetric,
  IOTF_CLASSES,
  type IotfClass,
  type IotfRow,
  type LifeEvent,
  toneColor,
} from '../../lib/patient-file';
import { cn, formatLongDate, formatNumber } from '../../lib/utils';

import { EventList, eventLines, EventTooltip, type HoveredEvent } from './MetricsChart';

const YEAR = 365.25 * 86_400_000;

type CurveKey = Exclude<keyof IotfRow, 'age'>;

/**
 * Below 2 years the IOTF has no cut-off: only the two lines the carnet de santé extends. Their zones
 * are coloured too, as on the PNNS chart: above IOTF-25 overweight (obesity included), between them
 * normal, below IOTF-17 thinness.
 */
const IOTF_START = 2;

/**
 * The curves, from the top, with the adult BMI each one reaches at 18, and the class of the zone
 * just below each curve (the zone above IOTF-30 is obesity, IOTF-35 only draws a line in it).
 * `early`: extended before 2 years, drawn thicker, as in the carnet.
 */
const CURVES: { key: CurveKey; label: string; below?: IotfClass; early?: boolean; dashed?: boolean }[] = [
  { key: 'severeObesity', label: 'Obésité sévère (IMC 35 à 18 ans)', dashed: true },
  { key: 'obesity', label: 'Obésité (IMC 30 à 18 ans)', below: 'OVERWEIGHT' },
  { key: 'overweight', label: 'Surpoids (IMC 25 à 18 ans)', below: 'NORMAL', early: true },
  { key: 'thinness1', label: 'Minceur grade 1 (IMC 18,5)', below: 'THINNESS_1' },
  { key: 'thinness2', label: 'Minceur grade 2 (IMC 17)', below: 'THINNESS_2', early: true },
  { key: 'thinness3', label: 'Minceur grade 3 (IMC 16)', below: 'THINNESS_3' },
];

/** The zones from the top, with the adult BMI that bounds them at 18. */
const ZONES: { class: IotfClass; range: string }[] = [
  { class: 'OBESITY', range: '≥ 30 à 18 ans' },
  { class: 'OVERWEIGHT', range: '25 à 30' },
  { class: 'NORMAL', range: '18,5 à 25' },
  { class: 'THINNESS_1', range: '17 à 18,5' },
  { class: 'THINNESS_2', range: '16 à 17' },
  { class: 'THINNESS_3', range: '< 16' },
];

const soft = (c: IotfClass) => toneColor(IOTF_CLASSES[c].tone, true);

type Point = CorpulenceChartData['points'][number] & { age: number };
/** One age of the chart: curve values, or one of the patient's measurements. */
type Row = { age: number; point?: Point } & Partial<Record<CurveKey | 'bmi', number>>;

/**
 * Curves and measurements on one list of ages, so hovering lands on each measurement (a measurement
 * rarely falls on an age of the curves). Lines join their values over the ages they skip.
 */
function chartRows(data: CorpulenceChartData, points: Point[]): Row[] {
  const curves = new Map<number, Row>();
  const at = (age: number) => curves.get(age) ?? curves.set(age, { age }).get(age)!;
  data.early.forEach(({ age, overweight, thinness2 }) => Object.assign(at(age), { overweight, thinness2 }));
  data.cutoffs.forEach(({ age, ...values }) => Object.assign(at(age), values));
  return [...curves.values(), ...points.map((p) => ({ age: p.age, bmi: p.bmi, point: p }))].sort((a, b) => a.age - b.age);
}

/**
 * The corpulence chart of a child or teenager (§ 3.1), as in the carnet de santé: their BMI against
 * age from birth to 18, on the curves of their sex served by the API. From 2 years the IOTF cut-offs
 * (Cole et al.), the zones between them coloured like the IOTF badges; before 2 years only IOTF-25
 * and IOTF-17 extended with the French curves, to show the corpulence peak, with their zones. Hovering
 * a measurement (and only a measurement) gives its weight and height. Values are also listed in
 * words: nothing is only readable on hover.
 */
export function CorpulenceChart({
  data,
  events = [],
  className,
}: {
  data: CorpulenceChartData;
  /** The patient's life events, drawn at their age like on the other curves */
  events?: LifeEvent[];
  className?: string;
}) {
  const [hovered, setHovered] = useState<HoveredEvent | null>(null);
  const points: Point[] = data.points.map((p) => ({ ...p, age: p.ageYears }));
  // The age on an event's date, from any measurement's date and age (to the day or so: ages are rounded to 0.01)
  const ref = points[0];
  const shownEvents = ref
    ? events
        .map((event) => ({ event, x: ref.age + (new Date(event.date).getTime() - new Date(ref.measuredAt).getTime()) / YEAR }))
        .filter(({ x }) => x >= 0 && x <= 18)
    : [];
  const low = Math.min(
    ...data.cutoffs.map((r) => r.thinness3),
    ...data.early.map((r) => r.thinness2),
    ...points.map((p) => p.bmi),
  );
  const high = Math.max(...data.cutoffs.map((r) => r.severeObesity), ...points.map((p) => p.bmi));
  // Even bounds, a tick every 2 points
  const domain: [number, number] = [Math.floor((low - 1) / 2) * 2, Math.ceil((high + 1) / 2) * 2];
  const ticks = Array.from({ length: (domain[1] - domain[0]) / 2 + 1 }, (_, i) => domain[0] + i * 2);
  const rows = chartRows(data, points);

  return (
    <div className="space-y-3">
      <div className={cn('relative h-80 w-full', className)} role="img" aria-label="Courbe de corpulence (IMC selon l’âge, de 0 à 18 ans)">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 12, right: 12, bottom: 4, left: -8 }}>
            {/* Painted from the top: each curve's area covers what is under it with the zone below it */}
            <ReferenceArea x1={IOTF_START} x2={18} y1={domain[0]} y2={domain[1]} fill={soft('OBESITY')} fillOpacity={1} />
            {data.early.length > 0 && (
              <ReferenceArea
                x1={data.early[0].age}
                x2={IOTF_START}
                y1={domain[0]}
                y2={domain[1]}
                fill={soft('OVERWEIGHT')}
                fillOpacity={1}
              />
            )}
            {CURVES.flatMap((curve) =>
              curve.below
                ? [
                    <Area
                      key={curve.key}
                      dataKey={curve.key}
                      connectNulls
                      baseValue={domain[0]}
                      fill={soft(curve.below)}
                      fillOpacity={1}
                      stroke="none"
                      activeDot={false}
                      tooltipType="none"
                      isAnimationActive={false}
                    />,
                  ]
                : [],
            )}
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
            <XAxis
              dataKey="age"
              type="number"
              domain={[0, 18]}
              ticks={[0, 2, 4, 6, 8, 10, 12, 14, 16, 18]}
              interval={0}
              allowDuplicatedCategory={false}
              tick={{ fontSize: 13, fill: 'hsl(var(--muted-foreground))' }}
              stroke="hsl(var(--border))"
            />
            <YAxis
              domain={domain}
              ticks={ticks}
              interval={0}
              allowDataOverflow
              tick={{ fontSize: 13, fill: 'hsl(var(--muted-foreground))' }}
              stroke="hsl(var(--border))"
              width={44}
            />
            <Tooltip content={(props) => <CorpulenceTooltip {...props} />} cursor={false} />
            {eventLines(shownEvents, setHovered)}
            {CURVES.map((curve) => (
              <Line
                key={curve.key}
                dataKey={curve.key}
                connectNulls
                name={curve.label}
                stroke="hsl(var(--muted-foreground))"
                strokeOpacity={curve.early ? 0.8 : 0.5}
                strokeWidth={curve.early ? 1.5 : 1}
                strokeDasharray={curve.dashed ? '4 3' : undefined}
                dot={false}
                activeDot={false}
                isAnimationActive={false}
              />
            ))}
            <Line
              dataKey="bmi"
              connectNulls
              name="IMC"
              stroke="hsl(var(--primary))"
              strokeWidth={2.5}
              dot={{ r: 4, fill: 'hsl(var(--primary))' }}
              activeDot={{ r: 6 }}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
        {hovered && <EventTooltip {...hovered} />}
      </div>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground" aria-label="Légende">
        <li className="flex items-center gap-1.5">
          <span className="inline-block h-1 w-5 rounded bg-primary" aria-hidden /> IMC du patient
        </li>
        {ZONES.map((zone) => {
          const { label, tone } = IOTF_CLASSES[zone.class];
          return (
            <li key={zone.class} className="flex items-center gap-1.5">
              <span
                className="inline-block size-3 rounded-sm border"
                style={{ background: toneColor(tone, true), borderColor: toneColor(tone) }}
                aria-hidden
              />
              <span style={{ color: toneColor(tone) }}>{label}</span> {zone.range}
            </li>
          );
        })}
        <li className="flex items-center gap-1.5">
          <span className="inline-block w-5 border-t border-dashed border-muted-foreground" aria-hidden /> IOTF-35, obésité sévère
        </li>
      </ul>
      <EventList events={shownEvents.map((e) => e.event)} />
      <p className="sr-only">
        {points
          .map(
            (p) =>
              `${formatLongDate(p.measuredAt)}, ${formatNumber(p.age, 1)} ans : IMC ${formatNumber(p.bmi)}, ` +
              `${formatMetric('WEIGHT', p.weightKg)}, ${formatMetric('HEIGHT', p.heightCm)}`,
          )
          .join(' ; ')}
      </p>
    </div>
  );
}

/** Only on one of the patient's measurements: its age, date, BMI, weight and height. Nothing between them. */
function CorpulenceTooltip({ active, payload }: { active?: boolean; payload?: readonly { payload?: unknown }[] }) {
  const point = active ? payload?.map((e) => (e.payload as Row | undefined)?.point).find(Boolean) : undefined;
  if (!point) return null;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-sm text-popover-foreground shadow-md">
      <p className="font-medium">{formatNumber(point.age, 1)} ans</p>
      <dl className="mt-1 grid grid-cols-[auto_auto] gap-x-3 tabular-nums">
        <dt className="text-muted-foreground">Mesure</dt>
        <dd>{formatLongDate(point.measuredAt)}</dd>
        <dt className="text-muted-foreground">IMC</dt>
        <dd className="font-medium">{formatNumber(point.bmi)}</dd>
        <dt className="text-muted-foreground">Poids</dt>
        <dd>{formatMetric('WEIGHT', point.weightKg)}</dd>
        <dt className="text-muted-foreground">Taille</dt>
        <dd>{formatMetric('HEIGHT', point.heightCm)}</dd>
      </dl>
    </div>
  );
}
