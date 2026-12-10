import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppointmentSearchDto, AppointmentStatus, AppointmentType, TableSortKey } from '@vp/types';
import { CalendarX, MoreHorizontal } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';

import { useIsRole } from '../../hooks/useAuth';
import { useShowPractices } from '../../hooks/useMe';
import { useDebouncedValue, useTableFilters } from '../../hooks/useTableFilters';
import { useTableSort } from '../../hooks/useTableSort';
import api from '../../lib/api';
import {
  boundsOf,
  type ColumnFilterDef,
  compact,
  type FilterValue,
  type Filters,
  instantsOf,
  listFilter,
  matchesNothing,
  NO_ROWS,
  textOf,
  valuesOf,
} from '../../lib/table';
import { formatLongDate, formatTime, todayISO } from '../../lib/utils';
import { EmptyState } from '../shared/EmptyState';
import { Pagination } from '../shared/Pagination';
import { StatusBadge } from '../shared/StatusBadge';
import { ColumnFilter } from '../shared/table/ColumnFilter';
import { FilteredEmptyRow } from '../shared/table/FilteredEmptyRow';
import { SortableHeader } from '../shared/table/SortableHeader';
import { TableFiltersBar } from '../shared/table/TableFiltersBar';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { LoadingSpinner } from '../ui/loading-screen';
import { toast } from '../ui/toaster';

type Column = TableSortKey<'appointments'>;

const STATUSES = [
  { value: 'SCHEDULED', label: 'Planifié' },
  { value: 'CONFIRMED', label: 'Confirmé' },
  { value: 'COMPLETED', label: 'Terminé' },
  { value: 'CANCELLED', label: 'Annulé' },
  { value: 'NO_SHOW', label: 'Absent' },
];
const TYPES = [
  { value: 'IN_PERSON', label: 'En cabinet' },
  { value: 'VIDEO', label: 'Vidéo' },
  { value: 'PHONE', label: 'Téléphone' },
];

/** « Type »: a list of the formulas of her appointments (in the component) */
const COLUMN_FILTERS: Record<Exclude<Column, 'formula'>, ColumnFilterDef> = {
  startAt: { type: 'date' },
  patient: { type: 'text' },
  type: { type: 'enum', options: TYPES },
  duration: { type: 'number', unit: 'min', integer: true },
  status: { type: 'enum', options: STATUSES },
};

interface ListedAppointment {
  id: string;
  patientId: string;
  startAt: string;
  duration: number;
  type: string;
  status: string;
  formula?: { label: string } | null;
  practice?: { name: string } | null;
  patient?: { firstName: string; lastName: string };
  practitioner?: { firstName: string; lastName: string };
}

/** What the list's columns send to the API. */
function searchBody(filters: Filters<Column>): AppointmentSearchDto {
  const duration = boundsOf(filters.duration);
  return compact({
    ...instantsOf(filters.startAt),
    patient: textOf(filters.patient),
    formulas: valuesOf(filters.formula),
    types: valuesOf(filters.type) as AppointmentType[] | undefined,
    statuses: valuesOf(filters.status) as AppointmentStatus[] | undefined,
    durationMin: duration.min,
    durationMax: duration.max,
  });
}

/**
 * Every appointment, sorted and filtered by each column, with quick status changes. It opens on
 * the appointments to come (« Date » from today); « Réinitialiser les filtres » comes back to that.
 * The filters travel in the body of POST /appointments/search: a patient's name never goes in a URL.
 */
export function AppointmentsTable() {
  // Assistants see every practitioner's appointments
  const showPractitioner = useIsRole('ASSISTANTE');
  const showPractice = useShowPractices();
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const { sort, toggle, ready } = useTableSort('appointments', { key: 'startAt', dir: 'asc' });
  const { filters, setFilter, reset, activeCount, changed } = useTableFilters<Column>({
    startAt: { type: 'date', from: todayISO() },
  });
  const sentFilters = useDebouncedValue(filters);

  const { data: formulaLabels = [] } = useQuery({
    queryKey: ['appointments', 'formula-labels'],
    queryFn: async () => (await api.get<string[]>('/appointments/formula-labels')).data,
  });
  const columnFilters: Record<Column, ColumnFilterDef> = { ...COLUMN_FILTERS, formula: listFilter(formulaLabels) };

  const body: AppointmentSearchDto = { ...searchBody(sentFilters), page, limit: 20, sort: sort.key, dir: sort.dir };
  const nothing = matchesNothing(sentFilters);
  const { data, isLoading } = useQuery({
    queryKey: ['appointments', 'list', body, nothing],
    queryFn: async () => (nothing ? NO_ROWS : (await api.post('/appointments/search', body)).data),
    placeholderData: (previous) => previous,
    enabled: ready,
  });

  const updateStatus = useMutation({
    mutationFn: ({ id, newStatus }: { id: string; newStatus: string }) =>
      api.patch(`/appointments/${id}`, { status: newStatus }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['appointments'] });
      toast({ title: 'Rendez-vous mis à jour' });
    },
  });

  const appointments: ListedAppointment[] = data?.data ?? [];
  const meta = data?.meta ?? { total: 0, page: 1, totalPages: 1 };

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
  const header = (key: Column, label: string) => (
    <SortableHeader
      label={label}
      sortKey={key}
      sort={sort}
      onSort={sortBy}
      className="first:pl-5"
      filter={<ColumnFilter label={label} def={columnFilters[key]} value={filters[key]} onChange={filterBy(key)} />}
    />
  );

  return (
    <div className="space-y-4">
      <Card className="overflow-hidden">
        <TableFiltersBar activeCount={changed ? activeCount : 0} onReset={resetFilters} shown={data?.meta.total} />
        {isLoading || !ready || !data ? (
          <LoadingSpinner />
        ) : appointments.length === 0 && activeCount === 0 ? (
          <EmptyState
            icon={CalendarX}
            title="Aucun rendez-vous pour l’instant"
            description="Les rendez-vous pris dans l’agenda apparaissent ici"
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-base">
              <thead>
                <tr className="border-b border-border bg-muted text-left text-sm text-muted-foreground">
                  {header('startAt', 'Date')}
                  {header('patient', 'Patient')}
                  {header('formula', 'Type')}
                  {header('type', 'Lieu')}
                  {header('duration', 'Durée')}
                  {header('status', 'Statut')}
                  <th className="px-5 py-3 text-right font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {appointments.length === 0 && <FilteredEmptyRow colSpan={7} onReset={resetFilters} />}
                {appointments.map((appt) => {
                  const name = `${appt.patient?.firstName ?? ''} ${appt.patient?.lastName ?? ''}`.trim();
                  const open = appt.status === 'SCHEDULED' || appt.status === 'CONFIRMED';
                  return (
                    <tr key={appt.id} className="h-14">
                      <td className="whitespace-nowrap py-2 pl-5 pr-3">
                        <Link to={`/appointments/${appt.id}`} className="font-medium hover:text-primary">
                          {formatLongDate(appt.startAt, true)} · {formatTime(appt.startAt)}
                        </Link>
                      </td>
                      <td className="px-3 py-2">
                        <Link to={`/patients/${appt.patientId}`} className="hover:text-primary">
                          {name}
                        </Link>
                        {showPractitioner && appt.practitioner && (
                          <p className="text-sm text-muted-foreground">
                            avec {appt.practitioner.firstName} {appt.practitioner.lastName}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {appt.formula?.label ?? <span className="text-muted-foreground">Non précisé</span>}
                      </td>
                      <td className="px-3 py-2">
                        <StatusBadge status={appt.type} />
                        {showPractice && appt.practice && (
                          <p className="text-sm text-muted-foreground">{appt.practice.name}</p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{appt.duration} min</td>
                      <td className="px-3 py-2">
                        <StatusBadge status={appt.status} />
                      </td>
                      <td className="px-5 py-2 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon" aria-label={`Actions pour le rendez-vous de ${name}`}>
                              <MoreHorizontal aria-hidden />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem asChild>
                              <Link to={`/appointments/${appt.id}`}>Voir le rendez-vous</Link>
                            </DropdownMenuItem>
                            {open && (
                              <>
                                <DropdownMenuSeparator />
                                {appt.status === 'SCHEDULED' && (
                                  <DropdownMenuItem
                                    onClick={() => updateStatus.mutate({ id: appt.id, newStatus: 'CONFIRMED' })}
                                  >
                                    Confirmer
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuItem
                                  onClick={() => updateStatus.mutate({ id: appt.id, newStatus: 'NO_SHOW' })}
                                >
                                  Marquer absent
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  className="text-destructive"
                                  onClick={() => updateStatus.mutate({ id: appt.id, newStatus: 'CANCELLED' })}
                                >
                                  Annuler le rendez-vous
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Pagination page={meta.page} totalPages={meta.totalPages} onChange={setPage} />
    </div>
  );
}
