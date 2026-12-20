/** The « Mesures » tab's timeline: measurements and life events, in one list. */
import type { LifeEvent, MeasureTimeline, MetricType, TimelineMeasurement } from './patient-file';

export type TimelineRow =
  | { kind: 'measurement'; id: string; date: string; measurement: TimelineMeasurement }
  | { kind: 'event'; id: string; date: string; event: LifeEvent };

/**
 * One list, latest first, of every measurement and life event. On the same day a life event comes
 * first (it explains what follows), then the measurements as the API ordered them.
 */
export function timelineRows(timeline: Pick<MeasureTimeline, 'measurements' | 'lifeEvents'>): TimelineRow[] {
  const rows: (TimelineRow & { order: number })[] = [
    ...timeline.lifeEvents.map((event, order) => ({
      kind: 'event' as const,
      id: `event-${event.id}`,
      date: event.date.slice(0, 10),
      event,
      order: order - timeline.lifeEvents.length,
    })),
    ...timeline.measurements.map((measurement, order) => ({
      kind: 'measurement' as const,
      id: `measurement-${measurement.id}`,
      date: measurement.measuredAt.slice(0, 10),
      measurement,
      order,
    })),
  ];
  return rows
    .sort((a, b) => b.date.localeCompare(a.date) || a.order - b.order)
    .map(({ order: _order, ...row }) => row);
}

/** The height curve is worth showing only when the height changed (a child, a teenager). */
export function heightChanges(measurements: Pick<TimelineMeasurement, 'type' | 'value'>[]): boolean {
  return new Set(measurements.filter((m) => m.type === 'HEIGHT').map((m) => m.value)).size > 1;
}

/** A point of the charts: one measurement, and for a weighing the BMI and the height it was computed with. */
export interface ChartPoint {
  type: MetricType;
  value: number;
  measuredAt: string;
  figures?: Pick<NonNullable<TimelineMeasurement['figures']>, 'minor' | 'height' | 'bmi'> | null;
}

/** A stretch of the weight curve where the BMI is computed with one height: its BMI zones are drawn in kg at that height. */
export interface HeightRun {
  from: number;
  to: number;
  heightCm: number;
}

/**
 * The stretches of the weight curve (oldest weighing first, times in ms) with one height each: a
 * weighing's height holds from it to the next weighing, the first one from `start`, the last one to
 * `end`. A weighing without a height (or a child's, read on the corpulence chart) has no stretch.
 */
export function heightRuns(weighings: { t: number; heightCm: number | null }[], start: number, end: number): HeightRun[] {
  const runs: HeightRun[] = [];
  weighings.forEach((w, i) => {
    const from = i === 0 ? start : w.t;
    const to = i === weighings.length - 1 ? end : weighings[i + 1].t;
    const last = runs.at(-1);
    if (w.heightCm === null) return;
    if (last && last.heightCm === w.heightCm && last.to === from) last.to = to;
    else runs.push({ from, to, heightCm: w.heightCm });
  });
  return runs;
}

/** Whether any measurement of these types was taken. */
export function hasAny(measurements: Pick<TimelineMeasurement, 'type'>[], types: MetricType[]): boolean {
  return measurements.some((m) => types.includes(m.type));
}

/** A number typed with a comma or a dot (« 72,5 »); null when it is not one. */
export function parseDecimal(raw: string): number | null {
  const value = Number(raw.trim().replace(',', '.'));
  return raw.trim() !== '' && Number.isFinite(value) && value > 0 ? value : null;
}
