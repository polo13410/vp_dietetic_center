import { useQuery } from '@tanstack/react-query';
import { differenceInCalendarDays, format, parseISO, subDays } from 'date-fns';
import { ArrowUpRight } from 'lucide-react';
import { useState } from 'react';

import api from '../../lib/api';
import { type AuditStats, type Column, parisDay } from '../../lib/audit';
import { apiMessage } from '../../lib/patient-import';
import type { Filters } from '../../lib/table';
import { CustomizableGrid } from '../shared/CustomizableGrid';
import { DatePicker } from '../shared/DatePicker';
import { Field } from '../shared/Field';
import { SegmentedControl } from '../shared/SegmentedControl';
import { Button } from '../ui/button';
import { LoadingSpinner } from '../ui/loading-screen';

import { ActivityChart, longDay } from './ActivityChart';
import { FilterChip } from './FilterChip';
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
type Period = { from: string; to: string };

/**
 * What the dashboard is narrowed to, on top of the period. Every figure clicked adds to it;
 * « Voir dans le journal » opens the journal on the same scope.
 */
export interface Scope {
  day: string | null;
  user: { id: string; name: string } | null;
  network: { network: string; ips: string[] } | null;
}

/** What a tile can do with a figure: narrow the dashboard, or open the journal on it. */
export interface Drill {
  scope: Scope;
  setDay: (day: string | null) => void;
  setUser: (user: Scope['user']) => void;
  setNetwork: (network: Scope['network']) => void;
  /** The journal on the current scope, plus these filters */
  openJournal: OpenJournal;
}

function useStats({ from, to }: Period, scope: Scope) {
  const params = {
    from,
    to,
    ...(scope.user && { userId: scope.user.id }),
    ...(scope.network && { network: scope.network.network }),
  };
  return useQuery({
    queryKey: ['audit-stats', params],
    queryFn: async () => (await api.get<AuditStats>('/audit-logs/stats', { params })).data,
    staleTime: 5 * 60_000,
    // A new filter keeps the figures on screen until the new ones come
    placeholderData: (previous) => previous,
  });
}

/**
 * The surveillance tab: the signals to check first, then the period's figures. A day, a user or
 * a network clicked narrows the whole dashboard (the filters show at the top and can be
 * removed one by one); the journal opens on the same scope when the detail is needed.
 */
export function AuditSurveillance({ openJournal }: { openJournal: OpenJournal }) {
  const [preset, setPreset] = useState<Preset>('30');
  const [period, setPeriod] = useState<Period>(() => lastDays(30));
  const [scope, setScope] = useState<Scope>({ day: null, user: null, network: null });
  const today = parisDay(new Date());

  const choose = (value: Preset) => {
    setPreset(value);
    if (value !== 'dates') setPeriod(lastDays(Number(value)));
    setScope((s) => ({ ...s, day: null }));
  };
  const changePeriod = (next: Period) => {
    setPeriod(next);
    setScope((s) => ({ ...s, day: null }));
  };

  // The timeline (per day, per hour) keeps the whole period; the rest follows the chosen day
  const timeline = useStats(period, scope);
  const detailPeriod = scope.day ? { from: scope.day, to: scope.day } : period;
  const detail = useStats(detailPeriod, scope);
  const filtered = Boolean(scope.day || scope.user || scope.network);

  const drill: Drill = {
    scope,
    setDay: (day) => setScope((s) => ({ ...s, day })),
    setUser: (user) => setScope((s) => ({ ...s, user })),
    setNetwork: (network) => setScope((s) => ({ ...s, network })),
    openJournal: (extra) =>
      openJournal({
        createdAt: { type: 'date', ...detailPeriod },
        ...(scope.user && { user: { type: 'enum', values: [scope.user.id] } }),
        ...(scope.network && { ipAddress: { type: 'enum', values: scope.network.ips } }),
        ...extra,
      }),
  };

  const stats = detail.data;
  const error = detail.error ?? timeline.error;

  return (
    <div className="space-y-6">
      <SignalList openJournal={openJournal} />

      {/* The scope of every figure below: stays in view while scrolling */}
      <div className="sticky top-0 z-30 -mx-1 flex flex-wrap items-end gap-x-4 gap-y-3 border-b bg-background px-1 py-3">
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
        <ul className="flex min-h-11 flex-1 flex-wrap items-center gap-2" aria-label="Filtres">
          {scope.day && <FilterChip label="Jour" value={longDay(scope.day)} onRemove={() => drill.setDay(null)} />}
          {scope.user && <FilterChip label="Utilisateur" value={scope.user.name} onRemove={() => drill.setUser(null)} />}
          {scope.network && (
            <FilterChip label="Réseau" value={scope.network.network} mono onRemove={() => drill.setNetwork(null)} />
          )}
          {filtered ? (
            <li>
              <Button variant="ghost" size="sm" onClick={() => setScope({ day: null, user: null, network: null })}>
                Tout effacer
              </Button>
            </li>
          ) : (
            <li className="text-sm text-muted-foreground">Cliquez un jour, un utilisateur ou un réseau pour filtrer</li>
          )}
        </ul>
        <Button variant="outline" onClick={() => drill.openJournal({})}>
          Voir dans le journal <ArrowUpRight aria-hidden />
        </Button>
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
              activity: { render: () => <ActivityChart perDay={timeline.data!.perDay} drill={drill} /> },
              heatmap: {
                render: () => (
                  <HourHeatmap heatmap={timeline.data!.heatmap} perDay={timeline.data!.perDay} today={today} drill={drill} />
                ),
              },
              topPatients: { render: () => <TopPatients patients={stats.topPatients} drill={drill} /> },
              networks: { render: () => <NetworksPanel networks={stats.networks} drill={drill} /> },
              users: { render: () => <UsersPanel users={stats.users} drill={drill} /> },
              // A new period starts again at its first page
              history: {
                render: () => (
                  <SignalHistory key={`${detailPeriod.from}-${detailPeriod.to}`} from={detailPeriod.from} to={detailPeriod.to} />
                ),
              },
            }}
          />
        </>
      )}
    </div>
  );
}
