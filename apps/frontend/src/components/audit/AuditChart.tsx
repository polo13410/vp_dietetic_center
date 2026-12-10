import { useQuery } from '@tanstack/react-query';
import { CHART_TIME_BUCKETS, type ChartData, type ChartSourceInfo } from '@vp/types';
import { BarChart3 } from 'lucide-react';

import type { AuditFilterState } from '../../hooks/useAuditFilters';
import { useDebouncedValue } from '../../hooks/useTableFilters';
import api from '../../lib/api';
import { CRITERIA, CRITERION_KEYS, criteriaParams, valuesFor } from '../../lib/audit-filters';
import { type ChartConfig, chartError, chartParams, DEFAULT_CHART, TIME_LABELS, xKey } from '../../lib/chart-config';
import { apiMessage } from '../../lib/patient-import';
import { matchesNothing } from '../../lib/table';
import { type Pick, ChartView } from '../charts/ChartView';
import { RangePicker } from '../charts/RangePicker';
import { Section } from '../shared/Section';
import { Button } from '../ui/button';
import { LoadingSpinner } from '../ui/loading-screen';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '../ui/select';

const NONE = 'none';

/**
 * The journal's chart, built by the admin: a measure, an X axis (time or a dimension), a breakdown
 * and a period, over the page's filter. A bar adds its value to that filter, so the table below
 * and the chart narrow together. Kept in the URL with the filter.
 */
export function AuditChart({ audit }: { audit: AuditFilterState }) {
  const { chart, setChart, filters, toggle } = audit;
  const { data: info } = useQuery({
    queryKey: ['charts', 'sources', chart.source],
    queryFn: async () => (await api.get<ChartSourceInfo>(`/charts/sources/${chart.source}`)).data,
    staleTime: Infinity,
  });
  const error = info && chartError(chart, info);
  // As the journal: a text being typed is sent once it settles
  const sent = useDebouncedValue(filters);
  const nothing = matchesNothing(sent);
  const params = chartParams(chart, criteriaParams(sent));
  const result = useQuery({
    queryKey: ['charts', 'aggregate', params],
    queryFn: async () =>
      (await api.get<ChartData>('/charts/aggregate', { params, paramsSerializer: { indexes: null } })).data,
    enabled: !!info && !error && !nothing,
    placeholderData: (previous) => previous,
    retry: false,
  });

  const set = (next: Partial<ChartConfig>) => setChart({ ...chart, ...next });
  const dims = info?.dimensions ?? [];
  const metric = info?.metrics.find((m) => m.key === chart.metric)?.label ?? '';
  // A dimension whose values the shared filter takes: a click on its bar filters
  const pickOf = (key?: string): Pick | undefined => {
    const param = dims.find((d) => d.key === key)?.filter;
    const criterion = CRITERION_KEYS.find((c) => CRITERIA[c].param === param);
    if (!criterion) return undefined;
    return { toggle: (value) => toggle(criterion, value), active: (value) => valuesFor(filters, criterion).includes(value) };
  };

  return (
    <Section
      icon={BarChart3}
      title="Graphique"
      description={result.data && !error && `${result.data.total.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} ${metric.toLowerCase()} sur la période`}
      action={<RangePicker value={chart.range} onChange={(range) => set({ range })} />}
    >
      {!info ? (
        <LoadingSpinner />
      ) : (
        <>
          <div className="mb-5 flex flex-wrap gap-3">
            <Menu label="Mesure" value={chart.metric} onChange={(metric) => set({ metric })}>
              {info.metrics.map((m) => (
                <SelectItem key={m.key} value={m.key}>
                  {m.label}
                </SelectItem>
              ))}
            </Menu>
            <Menu
              label="Axe X"
              value={xKey(chart.x)}
              onChange={(x) => {
                const time = CHART_TIME_BUCKETS.find((t) => t === x);
                // The breakdown cannot be the X axis too
                set({ x: time ? { time } : { dimension: x }, ...(chart.breakdown === x && { breakdown: undefined }) });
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
            <Menu label="Répartition" value={chart.breakdown ?? NONE} onChange={(b) => set({ breakdown: b === NONE ? undefined : b })}>
              <SelectItem value={NONE}>Aucune</SelectItem>
              {dims
                .filter((d) => d.key !== xKey(chart.x))
                .map((d) => (
                  <SelectItem key={d.key} value={d.key}>
                    {d.label}
                  </SelectItem>
                ))}
            </Menu>
          </div>

          {error || result.error ? (
            <div role="alert" className="space-y-3">
              <p className="text-base text-muted-foreground">
                Ce graphique ne peut pas être affiché. {error ?? apiMessage(result.error) ?? 'Réessayez.'}
              </p>
              {error && (
                <Button variant="outline" onClick={() => setChart(DEFAULT_CHART)}>
                  Revenir au graphique par défaut
                </Button>
              )}
            </div>
          ) : nothing ? (
            <p className="text-base text-muted-foreground">Aucune donnée pour ce filtre</p>
          ) : !result.data ? (
            <LoadingSpinner />
          ) : (
            <ChartView
              data={result.data}
              x={chart.x}
              metric={metric}
              pick={{ x: 'dimension' in chart.x ? pickOf(chart.x.dimension) : undefined, series: pickOf(chart.breakdown) }}
            />
          )}
        </>
      )}
    </Section>
  );
}

function Menu({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: React.ReactNode }) {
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
