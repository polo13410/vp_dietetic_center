import type { TableSortKey } from '@vp/types';
import { ChevronDown, ClipboardList, Play } from 'lucide-react';
import { Fragment, useState } from 'react';
import { Link, useNavigate } from 'react-router';

import { useClientTable } from '../../hooks/useClientTable';
import { useShowPractices } from '../../hooks/useMe';
import {
  type Consultation,
  formatDelta,
  formatPrice,
  PAYMENT_METHODS,
  sessionName,
  useConsultations,
} from '../../lib/patient-file';
import { type ClientColumn, type ColumnFilterDef, valuesFilter } from '../../lib/table';
import { cn, formatLongDate, formatNumber } from '../../lib/utils';
import { EmptyState } from '../shared/EmptyState';
import { Section } from '../shared/Section';
import { StatusBadge } from '../shared/StatusBadge';
import { ColumnFilter } from '../shared/table/ColumnFilter';
import { FilteredEmptyRow } from '../shared/table/FilteredEmptyRow';
import { SortableHeader } from '../shared/table/SortableHeader';
import { TableFiltersBar } from '../shared/table/TableFiltersBar';
import { Button } from '../ui/button';
import { LoadingSpinner } from '../ui/loading-screen';

type Column = TableSortKey<'sessions'>;

const NUMBERS: Column[] = ['weight', 'bmi', 'bmrMj', 'bmrKcal'];
/** Her columns; « Cabinet » only when she consults in several practices */
const columns = (withPractice: boolean): [Column, string][] => [
  ['sequence', 'Séance'],
  ['date', 'Date'],
  ['formula', 'Formule'],
  ...(withPractice ? [['practice', 'Cabinet'] as [Column, string]] : []),
  ['payment', 'Paiement'],
  ['weight', 'Poids'],
  ['bmi', 'IMC'],
  ['bmrMj', 'MB (MJ)'],
  ['bmrKcal', 'MB (kcal)'],
];

/** Formula and practice: a list of the values of her sessions (in the component) */
const FILTERS: Record<Exclude<Column, 'formula' | 'practice'>, ColumnFilterDef> = {
  sequence: { type: 'text', placeholder: 'Bilan, Suivi 2…' },
  date: { type: 'date' },
  payment: {
    type: 'enum',
    options: (Object.keys(PAYMENT_METHODS) as (keyof typeof PAYMENT_METHODS)[]).map((m) => ({
      value: m,
      label: PAYMENT_METHODS[m],
    })),
  },
  weight: { type: 'number', unit: 'kg' },
  bmi: { type: 'number' },
  bmrMj: { type: 'number' },
  bmrKcal: { type: 'number' },
};

const SORTS: Record<Column, ClientColumn<Consultation>> = {
  sequence: { sortValue: (s) => s.sequence, filterValue: (s) => sessionName(s.sequence) },
  date: { sortValue: (s) => s.date },
  formula: { sortValue: (s) => s.formulaLabel },
  practice: { sortValue: (s) => s.practice?.name },
  payment: { sortValue: (s) => PAYMENT_METHODS[s.paymentMethod], filterValue: (s) => s.paymentMethod },
  weight: { sortValue: (s) => s.figures.weight },
  bmi: { sortValue: (s) => s.figures.bmi?.value },
  bmrMj: { sortValue: (s) => s.figures.bmr?.mj },
  bmrKcal: { sortValue: (s) => s.figures.bmr?.kcal },
};

/**
 * Her « Suivi » sheet: one row per session, Bilan first, with the figures computed by the API. A row
 * opens the session; its arrow unfolds the texts to read them here.
 */
export function SessionsPanel({
  patientId,
  onStart,
  starting,
}: {
  patientId: string;
  /** Starts a new session (the page knows if there is an appointment today) */
  onStart: () => void;
  starting?: boolean;
}) {
  const { data: latestFirst = [], isLoading } = useConsultations(patientId);
  const sessions = [...latestFirst].reverse();
  const table = useClientTable('sessions', { key: 'sequence', dir: 'asc' }, sessions, SORTS);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const navigate = useNavigate();
  const showPractice = useShowPractices();
  const COLUMNS = columns(showPractice);
  const filters: Record<Column, ColumnFilterDef> = {
    ...FILTERS,
    formula: valuesFilter(sessions, (s) => s.formulaLabel),
    practice: valuesFilter(sessions, (s) => s.practice?.name),
  };

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  // The header already has the green « Nouvelle séance »: here it is secondary, except to start the bilan
  const startButton = (
    <Button onClick={onStart} disabled={starting} variant={sessions.length === 0 ? 'default' : 'outline'}>
      <Play aria-hidden /> {sessions.length === 0 ? 'Démarrer le bilan' : 'Nouvelle séance'}
    </Button>
  );

  if (isLoading) return <LoadingSpinner />;

  return (
    <Section
      icon={ClipboardList}
      title="Suivi"
      description={sessions.length > 0 && `${sessions.length} séance${sessions.length > 1 ? 's' : ''}`}
      action={sessions.length > 0 && startButton}
      flush
    >
      {sessions.length === 0 ? (
        <EmptyState illustration="pear" title="Aucune séance pour l’instant" action={startButton} />
      ) : (
        <div className="border-t">
          <TableFiltersBar activeCount={table.activeCount} onReset={table.reset} shown={table.rows.length} />
          <div className="overflow-x-auto">
            <table className="w-full min-w-[46rem] text-base">
              <thead className="bg-muted text-left text-sm text-muted-foreground">
                <tr>
                  {COLUMNS.map(([key, label]) => (
                    <SortableHeader
                      key={key}
                      label={label}
                      sortKey={key}
                      sort={table.sort}
                      onSort={table.toggle}
                      align={NUMBERS.includes(key) ? 'right' : 'left'}
                      className={cn(key === 'sequence' && 'pl-5')}
                      filter={
                        <ColumnFilter
                          label={label}
                          def={filters[key]}
                          value={table.filters[key]}
                          onChange={(value) => table.setFilter(key, value)}
                        />
                      }
                    />
                  ))}
                  <th scope="col" className="w-14 pr-3">
                    <span className="sr-only">Textes de la séance</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {table.rows.length === 0 && (
                  <FilteredEmptyRow colSpan={COLUMNS.length + 1} onReset={table.reset} />
                )}
                {table.rows.map((s) => {
                  const expanded = open.has(s.id);
                  return (
                    <Fragment key={s.id}>
                      <tr
                        className="h-14 cursor-pointer border-t transition-colors hover:bg-accent/50"
                        onClick={() => navigate(`/consultations/${s.id}`)}
                      >
                        <td className="whitespace-nowrap py-2 pl-5 pr-3 font-medium">
                          <Link
                            to={`/consultations/${s.id}`}
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {sessionName(s.sequence)}
                          </Link>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">{formatLongDate(s.date)}</td>
                        <td className="whitespace-nowrap px-3 py-2">
                          {s.formulaLabel ? (
                            <>
                              {s.formulaLabel}
                              {s.priceCents !== null && (
                                <span className="text-muted-foreground"> · {formatPrice(s.priceCents)}</span>
                              )}
                            </>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        {showPractice && (
                          <td className="whitespace-nowrap px-3 py-2">
                            {s.practice?.name ?? <span className="text-muted-foreground">—</span>}
                          </td>
                        )}
                        <td className="whitespace-nowrap px-3 py-2">
                          {s.paymentMethod === 'NONE' ? (
                            <StatusBadge status="UNPAID" tone="warning" label={PAYMENT_METHODS.NONE} />
                          ) : (
                            PAYMENT_METHODS[s.paymentMethod]
                          )}
                        </td>
                        <WeightCell session={s} />
                        <NumberCell value={s.figures.bmi?.value} />
                        <NumberCell value={s.figures.bmr?.mj} />
                        <NumberCell value={s.figures.bmr?.kcal} digits={1} />
                        <td className="py-1 pr-3 text-right">
                          <Button
                            size="icon"
                            variant="ghost"
                            aria-expanded={expanded}
                            aria-label={`${expanded ? 'Replier' : 'Lire'} les textes : ${sessionName(s.sequence)}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggle(s.id);
                            }}
                          >
                            <ChevronDown className={cn('transition-transform', expanded && 'rotate-180')} aria-hidden />
                          </Button>
                        </td>
                      </tr>
                      {expanded && (
                        <tr className="bg-background">
                          <td colSpan={COLUMNS.length + 1} className="px-5 pb-5 pt-2">
                            <SessionTexts session={s} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          {sessions.some((s) => s.figures.bmr?.adultFormulaForMinor) && (
            <p className="border-t px-5 py-3 text-sm text-muted-foreground">
              Avant 18 ans, le MB est calculé avec la formule de Black, une formule adulte.
            </p>
          )}
        </div>
      )}
    </Section>
  );
}

function NumberCell({ value, digits = 2 }: { value?: number | null; digits?: number }) {
  return (
    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
      {value != null ? formatNumber(value, digits) : <span className="text-muted-foreground">—</span>}
    </td>
  );
}

function WeightCell({ session }: { session: Consultation }) {
  const { weight } = session.figures;
  const delta = session.weightChange.sincePrevious;
  return (
    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
      {weight !== null ? (
        <>
          {formatNumber(weight, 1)} kg
          {delta !== null && <span className="block text-sm text-muted-foreground">{formatDelta('WEIGHT', delta)}</span>}
        </>
      ) : (
        <span className="text-muted-foreground">—</span>
      )}
    </td>
  );
}

/** The session's texts, in the order of her sheet. */
function SessionTexts({ session }: { session: Consultation }) {
  const texts = [
    ['Habitudes et évolution', session.habits],
    ['Travail en consultation', session.sessionWork],
    ['Conseils diététiques', session.advice],
  ] as const;
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {texts.map(([label, text]) => (
        <div key={label}>
          <p className="text-sm font-medium text-muted-foreground">{label}</p>
          <p className="whitespace-pre-line leading-relaxed">
            {text || <span className="text-muted-foreground">Rien d’écrit</span>}
          </p>
        </div>
      ))}
    </div>
  );
}
