import { useQuery } from '@tanstack/react-query';
import { Download, SearchX } from 'lucide-react';
import { useState } from 'react';

import { type AuditFilterState, useAuditCriteria } from '../../hooks/useAuditFilters';
import { useDebouncedValue } from '../../hooks/useTableFilters';
import { useTableSort } from '../../hooks/useTableSort';
import api from '../../lib/api';
import { AUDIT_ACTIONS, AUDIT_ENTITIES, type AuditEntry, type Column, downloadAuditCsv, patientRef } from '../../lib/audit';
import { journalDates, journalParams } from '../../lib/audit-filters';
import { apiMessage } from '../../lib/patient-import';
import { type FilterValue, matchesNothing, NO_ROWS } from '../../lib/table';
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

import { AuditChart } from './AuditChart';

/**
 * The journal: who read or changed what, and when, sorted and filtered by each column. Its
 * filters are the page's (in the URL): those set on the dashboard show here, and back.
 */
export function AuditJournal({ audit }: { audit: AuditFilterState }) {
  const { filters, setFilter, reset, activeCount } = audit;
  const { defs } = useAuditCriteria(filters);
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const { sort, toggle, ready } = useTableSort('audit', {
    key: 'createdAt',
    dir: 'desc',
  });
  const sentFilters = useDebouncedValue(filters);

  // A list text matching no value, or an address not typed whole: an empty list without asking the API
  const nothing = matchesNothing(sentFilters);
  const listParams = {
    ...journalParams(sentFilters),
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
          def={defs[key]}
          value={key === 'createdAt' ? journalDates(filters) : filters[key]}
          onChange={filterBy(key)}
        />
      }
    />
  );

  return (
    <div className="space-y-6">
      <AuditChart audit={audit} />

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
