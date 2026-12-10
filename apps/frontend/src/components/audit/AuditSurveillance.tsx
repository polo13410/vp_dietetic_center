import { useQuery } from '@tanstack/react-query';
import { format, parseISO, subDays } from 'date-fns';
import { useState } from 'react';

import api from '../../lib/api';
import { type AuditStats, type Column, parisDay } from '../../lib/audit';
import { apiMessage } from '../../lib/patient-import';
import type { Filters } from '../../lib/table';
import { DatePicker } from '../shared/DatePicker';
import { Field } from '../shared/Field';
import { SegmentedControl } from '../shared/SegmentedControl';
import { LoadingSpinner } from '../ui/loading-screen';

import { ActivityChart } from './ActivityChart';
import { HourHeatmap } from './HourHeatmap';
import { NetworksPanel } from './NetworksPanel';
import { SignalHistory } from './SignalHistory';
import { SignalList } from './SignalList';
import { StatTiles } from './StatTiles';
import { TopPatients } from './TopPatients';
import { UsersPanel } from './UsersPanel';

type Preset = '7' | '30' | '90' | 'dates';
const PRESETS = [
  { value: '7', label: '7 j' },
  { value: '30', label: '30 j' },
  { value: '90', label: '90 j' },
  { value: 'dates', label: 'Dates' },
] as const;

/** The last `days` days, today (Paris) included. */
function lastDays(days: number) {
  const to = parisDay(new Date());
  return { from: format(subDays(parseISO(to), days - 1), 'yyyy-MM-dd'), to };
}

export type OpenJournal = (filters: Filters<Column>) => void;

/**
 * The surveillance tab: the signals to check first, then the period's figures, so the admin
 * spots an unusual access fast and can cut it. Every figure opens the journal filtered on it.
 */
export function AuditSurveillance({ openJournal }: { openJournal: OpenJournal }) {
  const [preset, setPreset] = useState<Preset>('30');
  const [period, setPeriod] = useState(() => lastDays(30));
  const today = parisDay(new Date());

  const choose = (value: Preset) => {
    setPreset(value);
    if (value !== 'dates') setPeriod(lastDays(Number(value)));
  };

  const { data: stats, error, isLoading } = useQuery({
    queryKey: ['audit-stats', period.from, period.to],
    queryFn: async () => (await api.get<AuditStats>('/audit-logs/stats', { params: period })).data,
    staleTime: 5 * 60_000,
  });
  const journalOnPeriod = () => openJournal({ createdAt: { type: 'date', ...period } });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-4">
        <SegmentedControl label="Période" options={PRESETS} value={preset} onChange={choose} />
        {preset === 'dates' && (
          <>
            <Field label="Du" className="w-44">
              <DatePicker
                value={period.from}
                max={period.to}
                onChange={(from) => from && setPeriod((p) => ({ ...p, from }))}
              />
            </Field>
            <Field label="Au" className="w-44">
              <DatePicker
                value={period.to}
                min={period.from}
                max={today}
                onChange={(to) => to && setPeriod((p) => ({ ...p, to }))}
              />
            </Field>
          </>
        )}
      </div>

      <SignalList openJournal={openJournal} />

      {isLoading ? (
        <LoadingSpinner />
      ) : !stats ? (
        <p role="alert" className="rounded-lg bg-destructive/10 p-4 text-base text-destructive">
          {apiMessage(error) ?? 'Les chiffres de cette période n’ont pas pu être chargés. Réessayez.'}
        </p>
      ) : (
        <>
          <StatTiles totals={stats.totals} />
          <div className="grid items-start gap-6 xl:grid-cols-2">
            <ActivityChart perDay={stats.perDay} openJournal={openJournal} />
            <HourHeatmap heatmap={stats.heatmap} onOpen={journalOnPeriod} />
          </div>
          <div className="grid items-start gap-6 xl:grid-cols-2">
            <UsersPanel users={stats.users} openJournal={openJournal} />
            <NetworksPanel networks={stats.networks} openJournal={openJournal} />
          </div>
          <TopPatients patients={stats.topPatients} openJournal={openJournal} />
        </>
      )}

      {/* A new period starts again at its first page */}
      <SignalHistory key={`${period.from}-${period.to}`} from={period.from} to={period.to} />
    </div>
  );
}
