import { useQuery } from '@tanstack/react-query';
import { CHART_TIME_BUCKETS, type ChartData, type ChartSourceInfo } from '@vp/types';

import api from '../../lib/api';
import { type ChartConfig, chartError, chartParams, TIME_LABELS, xKey } from '../../lib/chart-config';
import { apiMessage } from '../../lib/patient-import';
import { LoadingSpinner } from '../ui/loading-screen';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '../ui/select';

import { type Pick, ChartView } from './ChartView';

const NONE = 'none';

/** The page's filter as a click can change it: by the filter parameter a dimension names (« day »: a day of a time axis). */
export type PickFor = (filterParam: string) => Pick | undefined;

/** A source's measures and dimensions (the editor's menus). */
export const sourceInfoQuery = (source: string) => ({
  queryKey: ['charts', 'sources', source],
  queryFn: async () => (await api.get<ChartSourceInfo>(`/charts/sources/${source}`)).data,
  staleTime: Infinity,
  retry: false,
});

/** A chart over the page's filter: its source's menus, then its figures once the source can draw it. */
export function useChart(config: ChartConfig, filter: Record<string, string | string[]>, enabled = true) {
  const info = useQuery(sourceInfoQuery(config.source));
  const error = info.error ? (apiMessage(info.error) ?? 'Cette source de données n’est pas disponible.') : info.data && chartError(config, info.data);
  const params = chartParams(config, filter);
  const result = useQuery({
    queryKey: ['charts', 'aggregate', params],
    queryFn: async () => (await api.get<ChartData>('/charts/aggregate', { params, paramsSerializer: { indexes: null } })).data,
    enabled: !!info.data && !error && enabled,
    placeholderData: (previous) => previous,
    retry: false,
  });
  const metric = info.data?.metrics.find((m) => m.key === config.metric)?.label ?? '';
  return { info: info.data, error: error || null, result, metric };
}
export type ChartState = ReturnType<typeof useChart>;

/** What a click on a bar or a legend entry of this chart filters. */
function picksOf(config: ChartConfig, info: ChartSourceInfo | undefined, pickFor?: PickFor) {
  const of = (key?: string) => {
    const param = info?.dimensions.find((d) => d.key === key)?.filter;
    return param && pickFor ? pickFor(param) : undefined;
  };
  const x = 'time' in config.x ? (config.x.time === 'day' ? pickFor?.('day') : undefined) : of(config.x.dimension);
  return { x, series: of(config.breakdown) };
}

function withoutNone(data: ChartData): ChartData {
  const keep = data.buckets.map((b) => b.key !== null || !!b.other);
  return {
    ...data,
    buckets: data.buckets.filter((_, i) => keep[i]),
    series: data.series.map((s) => ({ ...s, values: s.values.filter((_, i) => keep[i]) })),
    total: data.buckets.reduce((sum, b, i) => sum + (keep[i] ? b.total : 0), 0),
  };
}

/** The chart, or why it cannot be drawn: never an error page. */
export function ChartBody({
  chart,
  config,
  pickFor,
  nothing,
  fallback,
  hideNone,
}: {
  chart: ChartState;
  config: ChartConfig;
  pickFor?: PickFor;
  /** The filter matches nothing: no request */
  nothing?: boolean;
  /** Offered when the chart is no longer valid (back to a default) */
  fallback?: React.ReactNode;
  /** Leaves out the rows without a value (« Non renseigné »): entries about no file */
  hideNone?: boolean;
}) {
  const { error, result } = chart;
  if (error || result.error)
    return (
      <div role="alert" className="space-y-3">
        <p className="text-base text-muted-foreground">
          Ce graphique ne peut pas être affiché. {error ?? apiMessage(result.error) ?? 'Réessayez.'}
        </p>
        {error && fallback}
      </div>
    );
  if (nothing) return <p className="text-base text-muted-foreground">Aucune donnée pour ce filtre</p>;
  if (!chart.info || !result.data) return <LoadingSpinner />;
  const data = hideNone ? withoutNone(result.data) : result.data;
  return <ChartView data={data} x={config.x} metric={chart.metric} pick={picksOf(config, chart.info, pickFor)} />;
}

/** The editor's menus: measure, X axis (a time step or a dimension), breakdown. */
export function ChartMenus({ config, info, onChange }: { config: ChartConfig; info: ChartSourceInfo; onChange: (next: ChartConfig) => void }) {
  const set = (next: Partial<ChartConfig>) => onChange({ ...config, ...next });
  const dims = info.dimensions;
  return (
    <div className="flex flex-wrap gap-3">
      <Menu label="Mesure" value={config.metric} onChange={(metric) => set({ metric })}>
        {info.metrics.map((m) => (
          <SelectItem key={m.key} value={m.key}>
            {m.label}
          </SelectItem>
        ))}
      </Menu>
      <Menu
        label="Axe X"
        value={xKey(config.x)}
        onChange={(x) => {
          const time = CHART_TIME_BUCKETS.find((t) => t === x);
          // The breakdown cannot be the X axis too
          set({ x: time ? { time } : { dimension: x }, ...(config.breakdown === x && { breakdown: undefined }) });
        }}
      >
        <SelectGroup>
          {CHART_TIME_BUCKETS.map((t) => (
            <SelectItem key={t} value={t}>
              {TIME_LABELS[t]}
            </SelectItem>
          ))}
        </SelectGroup>
        <SelectGroup>
          {dims.map((d) => (
            <SelectItem key={d.key} value={d.key}>
              {d.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </Menu>
      <Menu label="Répartition" value={config.breakdown ?? NONE} onChange={(b) => set({ breakdown: b === NONE ? undefined : b })}>
        <SelectItem value={NONE}>Aucune</SelectItem>
        {dims
          .filter((d) => d.key !== xKey(config.x))
          .map((d) => (
            <SelectItem key={d.key} value={d.key}>
              {d.label}
            </SelectItem>
          ))}
      </Menu>
    </div>
  );
}

export function Menu({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm font-medium text-muted-foreground">
      {label}
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger className="w-52" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>{children}</SelectContent>
      </Select>
    </label>
  );
}
