import { useQuery } from '@tanstack/react-query';
import type { PaginatedResponse, PatientListItemDto, PatientSearchDto, TableSortKey } from '@vp/types';
import { Archive, FileUp, Plus, Search, UserX } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';

import { BmiBadge } from '../../components/patient-file/BmiBadge';
import { EmptyState } from '../../components/shared/EmptyState';
import { PageHeader } from '../../components/shared/PageHeader';
import { Pagination } from '../../components/shared/Pagination';
import { SegmentedControl } from '../../components/shared/SegmentedControl';
import { ColumnFilter } from '../../components/shared/table/ColumnFilter';
import { FilteredEmptyRow } from '../../components/shared/table/FilteredEmptyRow';
import { SortableHeader } from '../../components/shared/table/SortableHeader';
import { TableFiltersBar } from '../../components/shared/table/TableFiltersBar';
import { Button } from '../../components/ui/button';
import { Card } from '../../components/ui/card';
import { Input } from '../../components/ui/input';
import { LoadingSpinner } from '../../components/ui/loading-screen';
import { useIsRole } from '../../hooks/useAuth';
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
  textOf,
} from '../../lib/table';
import { calculateAge, formatLongDate } from '../../lib/utils';

type Filter = 'current' | 'archived';
const FILTERS = [
  { value: 'current', label: 'Suivis' },
  { value: 'archived', label: 'Archivés' },
] as const;

type Column = TableSortKey<'patients'>;
const COLUMN_FILTERS: Record<Column, ColumnFilterDef> = {
  name: { type: 'text' },
  age: { type: 'number', unit: 'ans', integer: true },
  bmi: { type: 'number' },
  phone: { type: 'text' },
  lastAppointmentAt: { type: 'date' },
  archivedAt: { type: 'date' },
};

/** Typing pauses this long before the list is searched */
const SEARCH_DELAY_MS = 300;

/**
 * The patients: those followed by default, archived ones behind the « Archivés » filter.
 * Filter and page live in the address, so going back returns to the same list. The search term
 * does not: a URL ends up in every log (Cloud Run, nginx), and search terms are names. It is kept
 * for the browser tab only (sessionStorage). Column filters stay on the page only and, like the
 * search term, always travel in the body of POST /patients/search.
 */
const SEARCH_KEY = 'patients-search';

function readStoredSearch(): string {
  try {
    return sessionStorage.getItem(SEARCH_KEY) ?? '';
  } catch {
    return '';
  }
}

function storeSearch(value: string) {
  try {
    if (value) sessionStorage.setItem(SEARCH_KEY, value);
    else sessionStorage.removeItem(SEARCH_KEY);
  } catch {
    // Storage unavailable (private mode): the search simply is not remembered
  }
}

/** What the list's columns send to the API. */
function patientSearchBody(filters: Filters<Column>): Partial<PatientSearchDto> {
  const age = boundsOf(filters.age);
  const bmi = boundsOf(filters.bmi);
  const last = instantsOf(filters.lastAppointmentAt);
  const archived = instantsOf(filters.archivedAt);
  return compact({
    name: textOf(filters.name),
    phone: textOf(filters.phone),
    ageMin: age.min,
    ageMax: age.max,
    bmiMin: bmi.min,
    bmiMax: bmi.max,
    lastAppointmentFrom: last.from,
    lastAppointmentTo: last.to,
    archivedFrom: archived.from,
    archivedTo: archived.to,
  });
}

export default function PatientsListPage() {
  // Assistants manage appointments: they neither create patients nor see their BMI
  const isAssistant = useIsRole('ASSISTANTE');
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState(readStoredSearch);
  const [typed, setTyped] = useState(search);
  const { sort, toggle, ready } = useTableSort('patients', { key: 'name', dir: 'asc' });
  const { filters, setFilter, reset, activeCount } = useTableFilters<Column>();
  const sentFilters = useDebouncedValue(filters, SEARCH_DELAY_MS);

  const page = parseInt(searchParams.get('page') ?? '1');
  const archived = searchParams.get('archived') === 'true';

  const update = (change: (params: URLSearchParams) => void) =>
    setSearchParams(
      (params) => {
        change(params);
        return params;
      },
      { replace: true },
    );
  const firstPage = () => update((p) => p.delete('page'));

  useEffect(() => {
    if (typed.trim() === search) return;
    const timer = setTimeout(
      () => {
        setSearch(typed.trim());
        storeSearch(typed.trim());
        firstPage();
      },
      SEARCH_DELAY_MS,
    );
    return () => clearTimeout(timer);
  }, [typed, search]);

  const body: PatientSearchDto = {
    ...patientSearchBody(sentFilters),
    ...(search ? { search } : {}),
    page,
    limit: 20,
    archived,
    sort: isAssistant && sort.key === 'bmi' ? 'name' : sort.key,
    dir: sort.dir,
  };
  const { data, isLoading } = useQuery<PaginatedResponse<PatientListItemDto>>({
    queryKey: ['patients', body],
    // Names and phone numbers never go in a URL, which every layer logs: always in the body
    queryFn: async () => (await api.post('/patients/search', body)).data,
    placeholderData: (previous) => previous,
    enabled: ready,
  });

  const sortBy = (key: Column) => {
    toggle(key);
    firstPage();
  };
  const filterBy = (key: Column) => (value: FilterValue | undefined) => {
    setFilter(key, value);
    firstPage();
  };
  const resetFilters = () => {
    reset();
    firstPage();
  };

  const newPatient = !isAssistant && (
    <>
      <Button asChild variant="outline">
        <Link to="/patients/import">
          <FileUp aria-hidden /> Importer
        </Link>
      </Button>
      <Button asChild>
        <Link to="/patients/new">
          <Plus aria-hidden /> Nouveau patient
        </Link>
      </Button>
    </>
  );

  const lastColumn: Column = archived ? 'archivedAt' : 'lastAppointmentAt';
  const header = (key: Column, label: string) => (
    <SortableHeader
      label={label}
      sortKey={key}
      sort={sort}
      onSort={sortBy}
      className="px-5"
      filter={<ColumnFilter label={label} def={COLUMN_FILTERS[key]} value={filters[key]} onChange={filterBy(key)} />}
    />
  );

  return (
    <>
      <PageHeader
        area="patients"
        title="Patients"
        subtitle={
          data
            ? `${data.meta.total} patient${data.meta.total > 1 ? 's' : ''} ${archived ? 'archivé' : 'suivi'}${data.meta.total > 1 ? 's' : ''}`
            : undefined
        }
        actions={newPatient}
      />

      <div className="space-y-6">
        <Card className="flex flex-wrap items-center gap-3 p-3">
          <label htmlFor="patients-search" className="sr-only">
            Rechercher un patient
          </label>
          <div className="relative min-w-[16rem] flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              id="patients-search"
              type="search"
              placeholder="Rechercher par nom, téléphone ou e-mail"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              className="pl-10"
            />
          </div>
          <SegmentedControl<Filter>
            label="Patients affichés"
            options={FILTERS}
            value={archived ? 'archived' : 'current'}
            onChange={(filter) =>
              update((p) => {
                if (filter === 'archived') p.set('archived', 'true');
                else p.delete('archived');
                p.delete('page');
              })
            }
          />
        </Card>

        <Card className="overflow-hidden">
          <TableFiltersBar activeCount={activeCount} onReset={resetFilters} shown={data?.meta.total} />
          {isLoading || !ready || !data ? (
            <LoadingSpinner />
          ) : !data.data.length && activeCount === 0 ? (
            search ? (
              <EmptyState
                icon={UserX}
                area="patients"
                title="Aucun patient ne correspond à cette recherche."
                description="Vérifiez l’orthographe, ou cherchez par téléphone."
                action={
                  <Button variant="outline" onClick={() => setTyped('')}>
                    Effacer la recherche
                  </Button>
                }
              />
            ) : archived ? (
              <EmptyState
                icon={Archive}
                area="patients"
                title="Aucun patient archivé."
                description="Un patient s’archive depuis son dossier, quand son suivi est terminé."
              />
            ) : (
              <EmptyState illustration="pear" title="Aucun patient pour l’instant." action={newPatient || undefined} />
            )
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-base">
                <thead>
                  <tr className="border-b border-border bg-muted text-left text-sm text-muted-foreground">
                    {header('name', 'Nom')}
                    {header('age', 'Âge')}
                    {!isAssistant && header('bmi', 'IMC')}
                    {header('phone', 'Téléphone')}
                    {header(lastColumn, archived ? 'Archivé le' : 'Dernier rendez-vous')}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {data.data.length === 0 && (
                    <FilteredEmptyRow colSpan={isAssistant ? 4 : 5} onReset={resetFilters} area="patients" />
                  )}
                  {data.data.map((patient) => (
                    <tr
                      key={patient.id}
                      // The whole row opens the file; the name stays a link for the keyboard
                      onClick={() => navigate(`/patients/${patient.id}`)}
                      className="h-14 cursor-pointer transition-colors hover:bg-muted/60"
                    >
                      <td className="px-5 py-3">
                        <Link
                          to={`/patients/${patient.id}`}
                          className="font-medium hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {patient.lastName} {patient.firstName}
                        </Link>
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-muted-foreground">
                        {calculateAge(patient.dateOfBirth ?? null)}
                      </td>
                      {!isAssistant && (
                        <td className="px-5 py-3">
                          {patient.bmi ? <BmiBadge bmi={patient.bmi} /> : <span className="text-muted-foreground">—</span>}
                        </td>
                      )}
                      <td className="whitespace-nowrap px-5 py-3 text-muted-foreground">{patient.phone ?? '—'}</td>
                      <td className="whitespace-nowrap px-5 py-3 text-muted-foreground">
                        {archived
                          ? formatLongDate(patient.archivedAt, true)
                          : patient.lastAppointmentAt
                            ? formatLongDate(patient.lastAppointmentAt, true)
                            : '—'}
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
            page={data.meta.page}
            totalPages={data.meta.totalPages}
            onChange={(next) => update((p) => p.set('page', String(next)))}
          />
        )}
      </div>
    </>
  );
}
