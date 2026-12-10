import { BarChart3, Pin } from 'lucide-react';

import type { AuditFilterState } from '../../hooks/useAuditFilters';
import { useLayout } from '../../hooks/useLayout';
import { useDebouncedValue } from '../../hooks/useTableFilters';
import { CRITERIA, CRITERION_KEYS, criteriaParams, valuesFor } from '../../lib/audit-filters';
import { chartTitle, configToTile, DEFAULT_CHART, newTileId } from '../../lib/chart-config';
import { matchesNothing } from '../../lib/table';
import { ChartBody, ChartMenus, type PickFor, useChart } from '../charts/ChartParts';
import { RangePicker } from '../charts/RangePicker';
import { Section } from '../shared/Section';
import { Button } from '../ui/button';
import { LoadingSpinner } from '../ui/loading-screen';
import { toast } from '../ui/toaster';

/** A click on a value of a dimension adds it to the page's criterion that takes it. */
export function auditPickFor(audit: Pick<AuditFilterState, 'filters' | 'toggle'>): PickFor {
  return (param) => {
    const criterion = CRITERION_KEYS.find((c) => CRITERIA[c].param === param);
    if (!criterion) return undefined;
    return { toggle: (value) => audit.toggle(criterion, value), active: (value) => valuesFor(audit.filters, criterion).includes(value) };
  };
}

/**
 * The journal's chart, built by the admin: a measure, an X axis (time or a dimension), a breakdown
 * and a period, over the page's filter. A bar adds its value to that filter, so the table below
 * and the chart narrow together. Kept in the URL with the filter; « Épingler » adds it to her
 * Surveillance dashboard.
 */
export function AuditChart({ audit }: { audit: AuditFilterState }) {
  const { chart: config, setChart, filters } = audit;
  // As the journal: a text being typed is sent once it settles
  const sent = useDebouncedValue(filters);
  const nothing = matchesNothing(sent);
  const chart = useChart(config, criteriaParams(sent), !nothing);
  const { info, result, error, metric } = chart;
  const layout = useLayout('audit');

  const pin = () => {
    const title = chartTitle(config, info!);
    layout.setBlocks([...layout.blocks, { id: newTileId(), size: 'L', hidden: false, chart: configToTile(config, title) }]);
    toast({ title: 'Graphique épinglé', description: `« ${title} » est sur votre tableau de bord Surveillance.` });
  };

  return (
    <Section
      icon={BarChart3}
      title="Graphique"
      description={result.data && !error && `${result.data.total.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} ${metric.toLowerCase()} sur la période`}
      action={
        <div className="flex flex-wrap items-center gap-2">
          <RangePicker value={config.range} onChange={(range) => setChart({ ...config, range })} />
          <Button variant="outline" onClick={pin} disabled={!info || !!error}>
            <Pin aria-hidden /> Épingler au tableau de bord
          </Button>
        </div>
      }
    >
      {!info && !error ? (
        <LoadingSpinner />
      ) : (
        <>
          {info && (
            <div className="mb-5">
              <ChartMenus config={config} info={info} onChange={setChart} />
            </div>
          )}
          <ChartBody
            chart={chart}
            config={config}
            pickFor={auditPickFor(audit)}
            nothing={nothing}
            fallback={
              <Button variant="outline" onClick={() => setChart(DEFAULT_CHART)}>
                Revenir au graphique par défaut
              </Button>
            }
          />
        </>
      )}
    </Section>
  );
}
