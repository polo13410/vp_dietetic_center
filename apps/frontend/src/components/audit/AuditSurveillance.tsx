import { useQuery } from '@tanstack/react-query';
import { differenceInCalendarDays, parseISO } from 'date-fns';
import { ArrowUpRight } from 'lucide-react';
import { useState } from 'react';

import { type AuditFilterState, useAuditCriteria } from '../../hooks/useAuditFilters';
import api from '../../lib/api';
import { type AuditStats, parisDay } from '../../lib/audit';
import {
  type AuditFilters,
  CRITERIA,
  CRITERION_KEYS,
  type Criterion,
  criteriaParams,
  lastDays,
  periodOf,
  valuesFor,
} from '../../lib/audit-filters';
import { isTime as isTimeAxis } from '../../lib/chart-config';
import { apiMessage } from '../../lib/patient-import';
import { ChartTileCard } from '../charts/ChartTileCard';
import { CustomizableGrid } from '../shared/CustomizableGrid';
import { DatePicker } from '../shared/DatePicker';
import { Field } from '../shared/Field';
import { SegmentedControl } from '../shared/SegmentedControl';
import { ColumnFilter } from '../shared/table/ColumnFilter';
import { Button } from '../ui/button';
import { LoadingSpinner } from '../ui/loading-screen';

import { auditPickFor } from './AuditChart';
import { FilterChip } from './FilterChip';
import { HourHeatmap } from './HourHeatmap';
import { NetworksPanel } from './NetworksPanel';
import { SignalHistory } from './SignalHistory';
import { SignalList } from './SignalList';
import { StatTiles } from './StatTiles';
import { UsersPanel } from './UsersPanel';

type Preset = '7' | '30' | '90' | 'dates';
const PRESETS = [
  { value: '7', label: '7 j' },
  { value: '30', label: '30 j' },
  { value: '90', label: '90 j' },
  { value: 'dates', label: 'Dates' },
] as const;

export type OpenJournal = (filters: AuditFilters) => void;

const longDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', timeZone: 'UTC' });
type Period = { from: string; to: string };

/** The preset the dates are (the last 7, 30 or 90 days), else « Dates ». */
function presetOf(filters: AuditFilters): Preset {
  if (!filters.createdAt) return '30';
  const period = periodOf(filters);
  const found = (['7', '30', '90'] as const).find((n) => {
    const last = lastDays(Number(n));
    return last.from === period.from && last.to === period.to;
  });
  return found ?? 'dates';
}

/** What a tile can do with a figure: narrow the dashboard, or open the journal on it. */
export interface Drill {
  filters: AuditFilters;
  day: string | null;
  setDay: (day: string | null) => void;
  /** Adds the value to the criterion's, or takes it out */
  toggle: (key: Criterion, value: string) => void;
  /** The journal on the current filters, plus these */
  openJournal: (extra?: AuditFilters) => void;
}

function useStats({ from, to }: Period, filters: AuditFilters) {
  const params = { from, to, ...criteriaParams(filters) };
  return useQuery({
    queryKey: ['audit-stats', params],
    queryFn: async () =>
      (await api.get<AuditStats>('/audit-logs/stats', { params, paramsSerializer: { indexes: null } })).data,
    staleTime: 5 * 60_000,
    // A new filter keeps the figures on screen until the new ones come
    placeholderData: (previous) => previous,
  });
}

/**
 * The surveillance tab: the signals to check first, then the period's figures. The filters are
 * the page's (in the URL, shared with the journal): picked at the top, or a day, a user, a
 * network, a device or a file clicked; each shows as a chip that removes it. « Voir dans le
 * journal » shows the entries behind the same figures.
 */
export function AuditSurveillance({ audit }: { audit: AuditFilterState }) {
  const { filters, setFilter, toggle, showJournal, reset } = audit;
  const { defs, labelOf } = useAuditCriteria(filters);
  // « Dates » chosen on the last 30 days still shows the date fields
  const [custom, setCustom] = useState(false);
  const preset = custom ? 'dates' : presetOf(filters);
  const period = periodOf(filters);
  const day = filters.day?.type === 'date' ? (filters.day.from ?? null) : null;
  const today = parisDay(new Date());

  const changePeriod = (next: Period | null) => setFilter('createdAt', next ? { type: 'date', ...next } : undefined);
  const choose = (value: Preset) => {
    setCustom(value === 'dates');
    // The default (30 days) is left out of the URL: a saved link keeps showing the last 30 days
    if (value !== 'dates') changePeriod(value === '30' ? null : lastDays(Number(value)));
  };

  // The timeline (per day, per hour) keeps the whole period; the rest follows the chosen day
  const timeline = useStats(period, filters);
  const detailPeriod = day ? { from: day, to: day } : period;
  const detail = useStats(detailPeriod, filters);
  const chips = CRITERION_KEYS.flatMap((key) => valuesFor(filters, key).map((value) => ({ key, value })));
  const filtered = Boolean(day || chips.length);

  const drill: Drill = {
    filters,
    day,
    setDay: (next) => setFilter('day', next ? { type: 'date', from: next, to: next } : undefined),
    toggle,
    openJournal: (extra = {}) => showJournal({ ...filters, ...extra }),
  };
  const stats = detail.data;
  const error = detail.error ?? timeline.error;
  // The charts: the page's criteria; a day of « Activité par jour » narrows the rest of the page
  const chartFilter = criteriaParams(filters);
  const pickFor = (param: string) =>
    param === 'day'
      ? { toggle: (key: string) => drill.setDay(day === key ? null : key), active: (key: string) => day === key }
      : auditPickFor(audit)(param);
  const span = (p: Period) => `${p.from}..${p.to}`;

  return (
    <div className="space-y-6">
      <SignalList openJournal={showJournal} />

      {/* The scope of every figure below: stays in view while scrolling */}
      <div className="sticky top-[var(--sticky-top)] z-25 -mx-1 flex flex-wrap items-end gap-x-4 gap-y-3 border-b bg-background px-1 py-3">
        <SegmentedControl label="Période" options={PRESETS} value={preset} onChange={choose} />
        {preset === 'dates' && (
          <>
            <Field label="Du" className="w-44">
              <DatePicker
                value={period.from}
                max={period.to}
                onChange={(from) => from && changePeriod({ ...period, from })}
              />
            </Field>
            <Field label="Au" className="w-44">
              <DatePicker
                value={period.to}
                min={period.from}
                max={today}
                onChange={(to) => to && changePeriod({ ...period, to })}
              />
            </Field>
          </>
        )}
        <div role="group" aria-label="Ajouter un filtre" className="flex flex-wrap items-center gap-2">
          {CRITERION_KEYS.map((key) => (
            <ColumnFilter
              key={key}
              label={CRITERIA[key].label}
              def={defs[key]}
              value={filters[key]}
              onChange={(value) => setFilter(key, value)}
            >
              {CRITERIA[key].label}
            </ColumnFilter>
          ))}
        </div>
        <Button variant="outline" onClick={() => showJournal()}>
          Voir dans le journal <ArrowUpRight aria-hidden />
        </Button>
        <ul className="flex min-h-11 basis-full flex-wrap items-center gap-2" aria-label="Filtres">
          {day && <FilterChip label="Jour" value={longDay(day)} onRemove={() => drill.setDay(null)} />}
          {chips.map(({ key, value }) => (
            <FilterChip
              key={`${key}-${value}`}
              label={CRITERIA[key].label}
              value={labelOf(key, value)}
              mono={key === 'ipAddress' || key === 'patientId'}
              onRemove={() => toggle(key, value)}
            />
          ))}
          {filtered ? (
            <li>
              <Button variant="ghost" size="sm" onClick={() => reset({ createdAt: filters.createdAt })}>
                Tout effacer
              </Button>
            </li>
          ) : (
            <li className="text-sm text-muted-foreground">Choisissez un filtre, ou cliquez un jour, un nom, un réseau</li>
          )}
        </ul>
      </div>

      {!stats || !timeline.data ? (
        detail.isLoading || timeline.isLoading ? (
          <LoadingSpinner />
        ) : (
          <p role="alert" className="rounded-lg bg-destructive/10 p-4 text-base text-destructive">
            {apiMessage(error) ?? 'Les chiffres de cette période n’ont pas pu être chargés. Réessayez.'}
          </p>
        )
      ) : (
        <>
          <StatTiles totals={stats.totals} days={differenceInCalendarDays(parseISO(detailPeriod.to), parseISO(detailPeriod.from)) + 1} drill={drill} />
          <CustomizableGrid
            tab="audit"
            profile="lg"
            scope="Cette disposition est enregistrée sur votre compte."
            blocks={{
              // Charts of the engine, on the page's period
              activity: {
                render: () => (
                  <ChartTileCard
                    tile={{ title: 'Activité par jour', source: 'audit', metric: 'accesses', x: 'day', breakdown: 'action', range: span(period) }}
                    filter={chartFilter}
                    pickFor={pickFor}
                  />
                ),
              },
              heatmap: {
                render: () => (
                  <HourHeatmap heatmap={timeline.data!.heatmap} perDay={timeline.data!.perDay} today={today} drill={drill} />
                ),
              },
              topPatients: {
                render: () => (
                  <ChartTileCard
                    tile={{ title: 'Dossiers les plus consultés', source: 'audit', metric: 'accesses', x: 'patient', range: span(detailPeriod) }}
                    filter={chartFilter}
                    hideNone
                    pickFor={pickFor}
                  />
                ),
              },
              networks: { render: () => <NetworksPanel networks={stats.networks} drill={drill} /> },
              users: { render: () => <UsersPanel users={stats.users} drill={drill} /> },
              // A new period starts again at its first page
              history: {
                render: () => (
                  <SignalHistory key={`${detailPeriod.from}-${detailPeriod.to}`} from={detailPeriod.from} to={detailPeriod.to} />
                ),
              },
            }}
            // Pinned charts follow the page's period as the app's do: a timeline keeps the whole
            // period, the rest narrows to the chosen day
            tile={(chart, edit) => (
              <ChartTileCard
                tile={{ ...chart, range: span(isTimeAxis(chart.x) ? period : detailPeriod) }}
                filter={chartFilter}
                pickFor={pickFor}
                onChange={(next) => edit.change({ ...next, range: chart.range })}
                onRemove={edit.remove}
              />
            )}
          />
        </>
      )}
    </div>
  );
}
