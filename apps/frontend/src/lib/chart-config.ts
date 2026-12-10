/**
 * A chart as the editor builds it: a source, a measure, an X axis (a time step or a dimension),
 * an optional breakdown and a period kept relative (« 30d ») so that it stays current. The filter
 * is the page's. The same shape can be saved as a dashboard tile.
 */
import { CHART_RANGE_PRESETS, CHART_TIME_BUCKETS, type ChartSourceInfo, type ChartTimeBucket, resolveChartRange } from '@vp/types';

import { parisDay } from './audit';

export interface ChartConfig {
  source: string;
  metric: string;
  x: { time: ChartTimeBucket } | { dimension: string };
  breakdown?: string;
  /** A preset (CHART_RANGE_PRESETS) or « 2026-11-01..2026-11-30 » */
  range: string;
}

export const DEFAULT_CHART: ChartConfig = { source: 'audit', metric: 'accesses', x: { time: 'day' }, range: '30d' };

export const TIME_LABELS: Record<ChartTimeBucket, string> = { hour: 'Par heure', day: 'Par jour', week: 'Par semaine', month: 'Par mois' };

/** The URL parameters of the chart, next to the filter's. */
export const CHART_PARAMS = ['metric', 'x', 'by', 'range'] as const;

const KEY = /^[a-zA-Z]{1,40}$/;
const RANGE = /^[a-z0-9.-]{2,30}$/;
const isTime = (x: string): x is ChartTimeBucket => (CHART_TIME_BUCKETS as readonly string[]).includes(x);

export const xKey = (x: ChartConfig['x']) => ('time' in x ? x.time : x.dimension);

/** The chart in the URL: what differs from the default only. */
export function chartToSearch(config: ChartConfig, search = new URLSearchParams()): URLSearchParams {
  if (config.metric !== DEFAULT_CHART.metric) search.set('metric', config.metric);
  if (xKey(config.x) !== xKey(DEFAULT_CHART.x)) search.set('x', xKey(config.x));
  if (config.breakdown) search.set('by', config.breakdown);
  if (config.range !== DEFAULT_CHART.range) search.set('range', config.range);
  return search;
}

/**
 * The chart of a URL. A key of the right shape is kept even if the source does not know it
 * (checked by chartError once the source is known); anything else falls back to the default.
 */
export function chartFromSearch(search: URLSearchParams): ChartConfig {
  const valid = (param: string, re: RegExp) => {
    const value = search.get(param);
    return value && re.test(value) ? value : undefined;
  };
  const x = valid('x', KEY);
  const by = valid('by', KEY);
  return {
    source: DEFAULT_CHART.source,
    metric: valid('metric', KEY) ?? DEFAULT_CHART.metric,
    x: x ? (isTime(x) ? { time: x } : { dimension: x }) : DEFAULT_CHART.x,
    ...(by && { breakdown: by }),
    range: valid('range', RANGE) ?? DEFAULT_CHART.range,
  };
}

/** What GET /charts/aggregate takes: the chart and the filter's parameters. */
export const chartParams = (config: ChartConfig, filter: Record<string, string | string[]>) => ({
  ...filter,
  source: config.source,
  metric: config.metric,
  x: xKey(config.x),
  ...(config.breakdown && { breakdown: config.breakdown }),
  range: config.range,
});

/** Why the source cannot draw this chart (a link to an old version, a hand-edited URL), or null. */
export function chartError(config: ChartConfig, info: ChartSourceInfo): string | null {
  const isDim = (key: string) => info.dimensions.some((d) => d.key === key);
  if (!info.metrics.some((m) => m.key === config.metric)) return `La mesure « ${config.metric} » n’existe pas.`;
  if ('dimension' in config.x && !isDim(config.x.dimension)) return `L’axe « ${config.x.dimension} » n’existe pas.`;
  if (config.breakdown && !isDim(config.breakdown)) return `La répartition « ${config.breakdown} » n’existe pas.`;
  if (config.breakdown === xKey(config.x)) return 'La répartition doit être différente de l’axe X.';
  if (!resolveChartRange(config.range, parisDay(new Date()))) return `La période « ${config.range} » n’est pas reconnue.`;
  return null;
}

const day = (key: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${key.slice(0, 10)}T12:00:00Z`).toLocaleDateString('fr-FR', { ...options, timeZone: 'UTC' });

/** How a step of a time axis reads: « 3 déc. », « 3 déc. 14 h », « sem. du 30 nov. », « déc. 2026 ». */
export function timeLabel(bucket: ChartTimeBucket, key: string, long = false): string {
  const options: Intl.DateTimeFormatOptions = long ? { weekday: 'long', day: 'numeric', month: 'long' } : { day: 'numeric', month: 'short' };
  switch (bucket) {
    case 'hour':
      return `${day(key, options)} ${Number(key.slice(11))} h`;
    case 'day':
      return day(key, options);
    case 'week':
      return `${long ? 'semaine' : 'sem.'} du ${day(key, { day: 'numeric', month: long ? 'long' : 'short' })}`;
    case 'month':
      return day(`${key}-01`, { month: long ? 'long' : 'short', year: 'numeric' });
  }
}

/** How a period reads: its preset, else its days. */
export function rangeLabel(range: string): string {
  if (range in CHART_RANGE_PRESETS) return CHART_RANGE_PRESETS[range as keyof typeof CHART_RANGE_PRESETS];
  const days = resolveChartRange(range, parisDay(new Date()));
  if (!days) return range;
  const long = (d: string) => day(d, { day: 'numeric', month: 'short', year: 'numeric' });
  return days.from === days.to ? long(days.from) : `${long(days.from)} – ${long(days.to)}`;
}

/** The colour of the i-th breakdown value; « Autres » in grey. */
export const seriesColor = (i: number, other?: boolean) => (other ? 'hsl(var(--muted-foreground) / 0.55)' : `var(--series-${i + 1})`);
