/**
 * A chart as the editor builds it: a source, a measure, an X axis (a time step or a dimension),
 * an optional breakdown and a period kept relative (« 30d ») so that it stays current. The filter
 * is the page's. The same shape can be saved as a dashboard tile.
 */
import {
  CHART_RANGE_PRESETS,
  CHART_TIME_BUCKETS,
  type ChartSourceInfo,
  type ChartTile,
  type ChartTimeBucket,
  MAX_TILE_TITLE,
  resolveChartRange,
} from '@vp/types';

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
export const isTime = (x: string): x is ChartTimeBucket => (CHART_TIME_BUCKETS as readonly string[]).includes(x);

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

/** A saved tile as the editor holds it. */
export const tileToConfig = ({ source, metric, x, breakdown, range }: ChartTile): ChartConfig => ({
  source,
  metric,
  x: isTime(x) ? { time: x } : { dimension: x },
  ...(breakdown && { breakdown }),
  range,
});

/** The chart as a tile, under this title. */
export const configToTile = (config: ChartConfig, title: string): ChartTile => ({
  title: title.trim().slice(0, MAX_TILE_TITLE),
  source: config.source,
  metric: config.metric,
  x: xKey(config.x),
  ...(config.breakdown && { breakdown: config.breakdown }),
  range: config.range,
});

/** A title that says what the chart shows: « Accès par jour, par action ». */
export function chartTitle(config: ChartConfig, info: ChartSourceInfo): string {
  const label = (key?: string) => info.dimensions.find((d) => d.key === key)?.label.toLowerCase() ?? key;
  const metric = info.metrics.find((m) => m.key === config.metric)?.label ?? config.metric;
  const x = 'time' in config.x ? TIME_LABELS[config.x.time].toLowerCase() : `par ${label(config.x.dimension)}`;
  return `${metric} ${x}${config.breakdown ? `, par ${label(config.breakdown)}` : ''}`;
}

/** A new tile's block id (« chart:… », as the API takes it). */
export const newTileId = () => `chart:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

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

// One formatter per set of options: toLocaleDateString builds one per call, and an axis has hundreds
const dayFormats = new Map<string, Intl.DateTimeFormat>();
function day(key: string, options: Intl.DateTimeFormatOptions) {
  const id = JSON.stringify(options);
  let format = dayFormats.get(id);
  if (!format) dayFormats.set(id, (format = new Intl.DateTimeFormat('fr-FR', { ...options, timeZone: 'UTC' })));
  const date = new Date(`${key.slice(0, 10)}T12:00:00Z`);
  // A key that is no date (the axis is being changed) reads « Invalid Date », as toLocaleDateString did, instead of throwing
  return Number.isNaN(date.getTime()) ? String(date) : format.format(date);
}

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

/** A round top for the axis and its steps (1, 2 or 5 × 10ⁿ), four steps at most. */
export function niceScale(max: number): number[] {
  if (max <= 0) return [0];
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  const top = Math.max(step, Math.ceil(max / step) * step);
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
}
