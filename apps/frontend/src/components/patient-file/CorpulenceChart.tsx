import { Area, CartesianGrid, ComposedChart, Line, ReferenceArea, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

import { type CorpulenceChartData, IOTF_CLASSES, type IotfClass, type IotfRow, toneColor } from '../../lib/patient-file';
import { cn, formatLongDate, formatNumber } from '../../lib/utils';

type CurveKey = Exclude<keyof IotfRow, 'age'>;

/**
 * The IOTF curves, from the top, with the adult BMI each one reaches at 18, and the class of the
 * zone just below each curve (the zone above the top curve is obesity).
 */
const CURVES: { key: CurveKey; label: string; below: IotfClass }[] = [
  { key: 'obesity', label: 'Obésité (IMC 30 à 18 ans)', below: 'OVERWEIGHT' },
  { key: 'overweight', label: 'Surpoids (IMC 25 à 18 ans)', below: 'NORMAL' },
  { key: 'thinness1', label: 'Minceur grade 1 (IMC 18,5)', below: 'THINNESS_1' },
  { key: 'thinness2', label: 'Minceur grade 2 (IMC 17)', below: 'THINNESS_2' },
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

/**
 * The corpulence chart of a child or teenager (§ 3.1): their BMI against age, on the IOTF cut-off
 * curves of their sex (Cole et al. 2000 and 2007, served by the API), the zones between the curves
 * coloured like the IOTF badges. Values are also listed in words: nothing is only readable on hover.
 */
export function CorpulenceChart({ data, className }: { data: CorpulenceChartData; className?: string }) {
  const points = data.points.map((p) => ({ age: p.ageYears, bmi: p.bmi, measuredAt: p.measuredAt }));
  const low = Math.min(...data.cutoffs.map((r) => r.thinness3), ...points.map((p) => p.bmi));
  const high = Math.max(...data.cutoffs.map((r) => r.obesity), ...points.map((p) => p.bmi));
  const domain: [number, number] = [Math.floor(low) - 1, Math.ceil(high) + 1];

  return (
    <div className="space-y-3">
      <div className={cn('h-72 w-full', className)} role="img" aria-label="Courbe de corpulence (IMC selon l’âge)">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart margin={{ top: 12, right: 12, bottom: 4, left: -8 }}>
            {/* Painted from the top: each curve's area covers what is under it with the zone below it */}
            <ReferenceArea y1={domain[0]} y2={domain[1]} fill={soft('OBESITY')} fillOpacity={1} />
            {CURVES.map((curve) => (
              <Area
                key={curve.key}
                data={data.cutoffs}
                dataKey={curve.key}
                baseValue={domain[0]}
                fill={soft(curve.below)}
                fillOpacity={1}
                stroke="none"
                activeDot={false}
                tooltipType="none"
                isAnimationActive={false}
              />
            ))}
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
            <XAxis
              dataKey="age"
              type="number"
              domain={[2, 18]}
              ticks={[2, 4, 6, 8, 10, 12, 14, 16, 18]}
              interval={0}
              allowDuplicatedCategory={false}
              tick={{ fontSize: 13, fill: 'hsl(var(--muted-foreground))' }}
              stroke="hsl(var(--border))"
            />
            <YAxis
              domain={domain}
              allowDataOverflow
              tick={{ fontSize: 13, fill: 'hsl(var(--muted-foreground))' }}
              stroke="hsl(var(--border))"
              width={44}
            />
            <Tooltip
              labelFormatter={(age) => `${formatNumber(Number(age), 1)} ans`}
              formatter={(value, name) => [formatNumber(Number(value)), name]}
              // Recharts 3 sorts by name by default: keep the curves from the top down, as drawn
              itemSorter={() => 0}
              contentStyle={{ fontSize: 14, borderRadius: 8 }}
            />
            {CURVES.map((curve) => (
              <Line
                key={curve.key}
                data={data.cutoffs}
                dataKey={curve.key}
                name={curve.label}
                stroke="hsl(var(--muted-foreground))"
                strokeOpacity={0.5}
                strokeWidth={1}
                dot={false}
                activeDot={false}
                isAnimationActive={false}
              />
            ))}
            <Line
              data={points}
              dataKey="bmi"
              name="IMC"
              stroke="hsl(var(--primary))"
              strokeWidth={2.5}
              dot={{ r: 4, fill: 'hsl(var(--primary))' }}
              activeDot={{ r: 6 }}
              isAnimationActive={false}
            />
          </ComposedChart>
        </ResponsiveContainer>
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
      </ul>
      <p className="sr-only">
        {points
          .map((p) => `${formatLongDate(p.measuredAt)}, ${formatNumber(p.age, 1)} ans : IMC ${formatNumber(p.bmi)}`)
          .join(' ; ')}
      </p>
      <p className="text-sm text-muted-foreground">
        Seuils internationaux IOTF ({data.sex === 'F' ? 'filles' : 'garçons'}) : {data.sources.join(' ; ')}.
      </p>
    </div>
  );
}
