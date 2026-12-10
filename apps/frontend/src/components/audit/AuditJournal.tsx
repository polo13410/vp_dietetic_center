import { useQuery } from '@tanstack/react-query';
import type { UserDto } from '@vp/types';
import { Download, SearchX } from 'lucide-react';
import { useState } from 'react';

import {
  useDebouncedValue,
  useTableFilters,
} from '../../hooks/useTableFilters';
import { useTableSort } from '../../hooks/useTableSort';
import { useUsers } from '../../hooks/useUsers';
import api from '../../lib/api';
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITIES,
  type AuditAction,
  type AuditEntry,
  type Column,
  downloadAuditCsv,
  patientRef,
} from '../../lib/audit';
import { apiMessage } from '../../lib/patient-import';
import {
  type ColumnFilterDef,
  compact,
  containsOf,
  type FilterValue,
  type Filters,
  instantsOf,
  listFilter,
  matchesNothing,
  NO_ROWS,
  textOf,
  valuesOf,
} from '../../lib/table';
import { formatLongDate, formatTime } from '../../lib/utils';
import { EmptyState } from '../shared/EmptyState';
import { Pagination } from '../shared/Pagination';
import { StatusBadge } from '../shared/StatusBadge';
import { ColumnFilter } from '../shared/table/ColumnFilter';
import { FilteredEmptyRow } from '../shared/table/FilteredEmptyRow';
import { SortableHeader } from '../shared/table/SortableHeader';
import { TableFiltersBar } from '../shared/table/TableFiltersBar';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { LoadingSpinner } from '../ui/loading-screen';
import { toast } from '../ui/toaster';

/** What the journal's columns send to the API (ids, actions, references: nothing about patients). */
function auditParams(filters: Filters<Column>) {
  const ref = textOf(filters.patientId)?.replace(/^#/, '');
  const ip = ipContains(filters);
  return compact({
    ...instantsOf(filters.createdAt),
    userIds: valuesOf(filters.user),
    deviceIds: valuesOf(filters.device),
    actions: valuesOf(filters.action),
    entities: valuesOf(filters.entity),
    // Only what the API accepts: a reference is hexadecimal
    patientRef: ref && /^[0-9a-f-]{1,36}$/i.test(ref) ? ref : undefined,
    // « Contient » is matched by the API: the addresses holding it may be many, and new ones come in
    ipContains: ip ?? undefined,
    ips: ip === undefined ? valuesOf(filters.ipAddress) : undefined,
  });
}

/** The « contient » text of the IP filter; null when no address can hold it (the API would refuse it). */
function ipContains(filters: Filters<Column>): string | null | undefined {
  const text = containsOf(filters.ipAddress);
  if (text === undefined) return undefined;
  return /^[0-9a-f.:]{1,45}$/i.test(text) ? text : null;
}

/** The journal: who read or changed what, and when, sorted and filtered by each column. */
export function AuditJournal({
  filters,
  setFilter,
  reset,
  activeCount,
}: ReturnType<typeof useTableFilters<Column>>) {
  const { data: users = [] } = useUsers();
  const { data: ipAddresses = [] } = useQuery({
    queryKey: ['audit-logs', 'ip-addresses'],
    queryFn: async () =>
      (await api.get<string[]>('/audit-logs/ip-addresses')).data,
  });
  const { data: devices = [] } = useQuery({
    queryKey: ['audit-logs', 'devices'],
    queryFn: async () =>
      (
        await api.get<{ id: string; label: string; user: string }[]>(
          '/audit-logs/devices',
        )
      ).data,
  });
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const { sort, toggle, ready } = useTableSort('audit', {
    key: 'createdAt',
    dir: 'desc',
  });
  const sentFilters = useDebouncedValue(filters);

  const columnFilters: Record<Column, ColumnFilterDef> = {
    createdAt: { type: 'date' },
    user: {
      type: 'enum',
      options: (users as UserDto[]).map((u) => ({
        value: u.id,
        label: `${u.firstName} ${u.lastName}`,
      })),
    },
    action: {
      type: 'enum',
      options: (Object.keys(AUDIT_ACTIONS) as AuditAction[]).map((a) => ({
        value: a,
        label: AUDIT_ACTIONS[a].label,
      })),
    },
    entity: {
      type: 'enum',
      options: Object.entries(AUDIT_ENTITIES).map(([value, label]) => ({
        value,
        label,
      })),
    },
    patientId: { type: 'text', placeholder: '#1a2b3c4d' },
    ipAddress: listFilter(ipAddresses, true),
    device: {
      type: 'enum',
      options: devices.map((d) => ({
        value: d.id,
        label: `${d.label} — ${d.user}`,
      })),
    },
  };

  // A list text matching no value, or no possible address: an empty list without asking the API
  const nothing =
    matchesNothing({ ...sentFilters, ipAddress: undefined }) ||
    ipContains(sentFilters) === null;
  const listParams = {
    ...auditParams(sentFilters),
    sort: sort.key,
    dir: sort.dir,
  };
  const params = { ...listParams, page: String(page), limit: '50' };
  const { data, isLoading } = useQuery({
    queryKey: ['audit-logs', params, nothing],
    queryFn: async () =>
      nothing
        ? NO_ROWS
        : (
            await api.get<{
              data: AuditEntry[];
              meta: { total: number; totalPages: number };
            }>('/audit-logs', {
              params,
              // Lists as `actions=READ&actions=EXPORT`
              paramsSerializer: { indexes: null },
            })
          ).data,
    placeholderData: (previous) => previous,
    enabled: ready,
  });

  const sortBy = (key: Column) => {
    toggle(key);
    setPage(1);
  };
  const filterBy = (key: Column) => (value: FilterValue | undefined) => {
    setFilter(key, value);
    setPage(1);
  };
  const resetFilters = () => {
    reset();
    setPage(1);
  };
  const exportCsv = async () => {
    setExporting(true);
    try {
      await downloadAuditCsv(listParams);
    } catch (err) {
      toast({
        title:
          apiMessage(err) ?? 'L’export n’a pas pu être préparé. Réessayez.',
        variant: 'destructive',
      });
    } finally {
      setExporting(false);
    }
  };
  const entries = data?.data ?? [];
  const header = (key: Column, label: string) => (
    <SortableHeader
      label={label}
      sortKey={key}
      sort={sort}
      onSort={sortBy}
      className="first:pl-5"
      filter={
        <ColumnFilter
          label={label}
          def={columnFilters[key]}
          value={filters[key]}
          onChange={filterBy(key)}
        />
      }
    />
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-base text-muted-foreground" aria-live="polite">
          {data?.meta.total ?? 0} entrée{(data?.meta.total ?? 0) > 1 ? 's' : ''}
        </p>
        {/* Nothing matches: the export would drop the filter that empties the table */}
        <Button variant="outline" onClick={exportCsv} disabled={exporting || nothing}>
          <Download aria-hidden /> Exporter (CSV)
        </Button>
      </div>

      <Card className="overflow-hidden">
        <TableFiltersBar activeCount={activeCount} onReset={resetFilters} />
        {isLoading || !ready || !data ? (
          <LoadingSpinner />
        ) : entries.length === 0 && activeCount === 0 ? (
          <EmptyState icon={SearchX} title="Aucune entrée pour l’instant" />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-base">
              <thead>
                <tr className="border-b border-border bg-muted text-left text-sm text-muted-foreground">
                  {header('createdAt', 'Date')}
                  {header('user', 'Utilisateur')}
                  {header('action', 'Action')}
                  {header('entity', 'Sur')}
                  {header('patientId', 'Dossier')}
                  {header('ipAddress', 'Adresse IP')}
                  {header('device', 'Appareil')}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {entries.length === 0 && (
                  <FilteredEmptyRow colSpan={7} onReset={resetFilters} />
                )}
                {entries.map((e) => (
                  <tr key={e.id} className="h-14">
                    <td className="whitespace-nowrap py-2 pl-5 pr-3 tabular-nums">
                      {formatLongDate(e.createdAt, true)} ·{' '}
                      {formatTime(e.createdAt)}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2">
                      {e.user.firstName} {e.user.lastName}
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge
                        status={e.action}
                        label={AUDIT_ACTIONS[e.action]?.label ?? e.action}
                        tone={AUDIT_ACTIONS[e.action]?.tone ?? 'neutral'}
                      />
                    </td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {AUDIT_ENTITIES[e.entity] ?? e.entity}
                    </td>
                    <td className="px-3 py-2">
                      {e.patientId ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="font-mono"
                          onClick={() =>
                            filterBy('patientId')({
                              type: 'text',
                              value: e.patientId!,
                            })
                          }
                          aria-label={`Voir tous les accès au dossier ${patientRef(e.patientId)}`}
                        >
                          {patientRef(e.patientId)}
                        </Button>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2 font-mono text-xs text-muted-foreground">
                      {e.ipAddress ?? '—'}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                      {e.deviceLabel}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {data && (
        <Pagination
          page={page}
          totalPages={data.meta.totalPages}
          onChange={setPage}
        />
      )}
    </div>
  );
}
