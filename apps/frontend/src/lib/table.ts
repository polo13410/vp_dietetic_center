/**
 * Sort and filters of the tables. The sort of each table is saved on her account (useTableSort);
 * filters live only while the page is open (useTableFilters). Fully loaded lists are sorted and
 * filtered here (applyTableView); paginated ones send the same values to the API.
 */
import type { SortDir, TableId, TableSort } from '@vp/types';
import { format } from 'date-fns';

/** What a filter holds, by the type of its column. */
export type FilterValue =
  | { type: 'text'; value: string }
  /**
   * `values`: the accepted values (any of them). Ticked values win; with nothing ticked, `text`
   * (typed in the list's field) acts as « contient »: `values` are then the options whose label
   * contains it, so every reader (applyTableView, the API) only reads `values`. A text that
   * matches nothing keeps every row out.
   */
  | { type: 'enum'; values: string[]; text?: string }
  /** Days (YYYY-MM-DD), both included */
  | { type: 'date'; from?: string; to?: string }
  | { type: 'number'; min?: number; max?: number };

export type FilterType = FilterValue['type'];

/** How a column is filtered: its type, and the choices of an enum column. */
export type ColumnFilterDef =
  | { type: 'text'; placeholder?: string }
  /** `mono`: the table shows these values in monospace (IP addresses), the list does too */
  /**
   * `typed`: a text it accepts is itself the value (an IP network), instead of « contient »;
   * `hint` says what to type
   */
  | { type: 'enum'; options: readonly Option[]; mono?: boolean; typed?: { valid: (text: string) => boolean; hint: string } }
  | { type: 'date' }
  | { type: 'number'; unit?: string; integer?: boolean };

/** A list to tick whose choices are the values found in the rows (a formula, a practice, a payer). */
export function valuesFilter<Row>(rows: readonly Row[], read: (row: Row) => string | null | undefined): ColumnFilterDef {
  return listFilter(rows.map(read));
}

/** A list to tick of these values, each once, in alphabetical order. */
export function listFilter(values: readonly (string | null | undefined)[], mono?: boolean): ColumnFilterDef {
  const unique = [...new Set(values.filter((v): v is string => !!v))].sort(collator.compare);
  return { type: 'enum', options: unique.map((value) => ({ value, label: value })), ...(mono && { mono }) };
}

export type Filters<K extends string = string> = Partial<Record<K, FilterValue>>;

type Option = { value: string; label: string };

/** The options whose label contains the text (accents and case ignored, every word). */
export function optionsContaining<O extends Option>(options: readonly O[], text: string): O[] {
  return options.filter((o) => matchesFilter(o.label, { type: 'text', value: text }));
}

/**
 * A list filter once a box is ticked or a text typed: the ticked values if any, else every
 * option containing the text; undefined when both are empty.
 */
export function listFilterValue(options: readonly Option[], ticked: string[], text: string): FilterValue | undefined {
  if (ticked.length) return { type: 'enum', values: ticked };
  if (!text.trim()) return undefined;
  return { type: 'enum', values: optionsContaining(options, text).map((o) => o.value), text };
}

/** The « contient » text of a list filter with nothing ticked, or undefined. */
export const containsOf = (filter: FilterValue | undefined) =>
  filter?.type === 'enum' && filter.text?.trim() ? filter.text.trim() : undefined;

/** A list filter whose text matches no value: the list is empty, no need to ask the API. */
export const matchesNothing = (filters: Filters) =>
  Object.values(filters).some((f) => !!containsOf(f) && f?.type === 'enum' && f.values.length === 0);

/** Whether a filter keeps some rows out (an empty one does nothing). */
export function isActiveFilter(filter: FilterValue | undefined): filter is FilterValue {
  if (!filter) return false;
  switch (filter.type) {
    case 'text':
      return filter.value.trim() !== '';
    case 'enum':
      return filter.values.length > 0 || !!filter.text?.trim();
    case 'date':
      return !!filter.from || !!filter.to;
    case 'number':
      return filter.min !== undefined || filter.max !== undefined;
  }
}

// ─── Sort ──────────────────────────────────────────────────────────────────────

/**
 * The sort after a click on a column's header: another column is sorted ascending, then
 * descending, then back to the table's default order (null: nothing saved). A click always
 * changes the order shown: on the default column, it starts from the other direction.
 */
export function nextSort<T extends TableId>(
  current: TableSort<T>,
  defaultSort: TableSort<T>,
  key: TableSort<T>['key'],
): TableSort<T> | null {
  const same = (a: TableSort<T>, b: TableSort<T>) => a.key === b.key && a.dir === b.dir;
  let next: TableSort<T> | null;
  if (current.key !== key) next = { key, dir: 'asc' };
  else if (current.dir === 'asc') next = { key, dir: 'desc' };
  else next = null;
  if (same(next ?? defaultSort, current)) next = { key, dir: current.dir === 'asc' ? 'desc' : 'asc' };
  return next && same(next, defaultSort) ? null : next;
}

// ─── Fully loaded lists ──────────────────────────────────────────────────────────

type Cell = string | number | null | undefined;

/** How a column of a fully loaded list is sorted and filtered. */
export interface ClientColumn<Row> {
  /** The value sorted by (text, number, or ISO date); empty values go last */
  sortValue?: (row: Row) => Cell;
  /**
   * The value filtered on, by the filter's type: text (contains, accents and case ignored),
   * enum (one of the ticked values; several values: any of them), date (ISO date or instant),
   * number. Defaults to sortValue.
   */
  filterValue?: (row: Row) => Cell | string[];
}

/** « Élodie » and « elodie » match: lower case, without accents. */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

/** The local day (YYYY-MM-DD) of an ISO date or instant. */
export function dayOf(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : format(date, 'yyyy-MM-dd');
}

export function matchesFilter(value: Cell | string[], filter: FilterValue): boolean {
  switch (filter.type) {
    case 'text': {
      if (value === null || value === undefined) return false;
      const text = fold(Array.isArray(value) ? value.join(' ') : String(value));
      return fold(filter.value).split(/\s+/).filter(Boolean).every((word) => text.includes(word));
    }
    case 'enum': {
      const values = Array.isArray(value) ? value : value === null || value === undefined ? [] : [String(value)];
      return values.some((v) => filter.values.includes(v));
    }
    case 'date': {
      if (typeof value !== 'string' || !value) return false;
      const day = dayOf(value);
      return (!filter.from || day >= filter.from) && (!filter.to || day <= filter.to);
    }
    case 'number': {
      if (typeof value !== 'number' || Number.isNaN(value)) return false;
      return (filter.min === undefined || value >= filter.min) && (filter.max === undefined || value <= filter.max);
    }
  }
}

const collator = new Intl.Collator('fr', { sensitivity: 'base', numeric: true });

export function compareCells(a: Cell, b: Cell, dir: SortDir): number {
  const empty = (v: Cell) => v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));
  // Empty values last, whichever the direction
  if (empty(a) || empty(b)) return empty(a) === empty(b) ? 0 : empty(a) ? 1 : -1;
  const order = typeof a === 'number' && typeof b === 'number' ? a - b : collator.compare(String(a), String(b));
  return dir === 'asc' ? order : -order;
}

/**
 * The rows kept by the filters, in the sort's order. Rows with the same value keep the order
 * they came in (the API's order), so the result never changes from one render to the next.
 */
export function applyTableView<Row, K extends string>(
  rows: readonly Row[],
  columns: Partial<Record<K, ClientColumn<Row>>>,
  sort: { key: K; dir: SortDir } | null,
  filters: Filters<K>,
): Row[] {
  const active = (Object.entries(filters) as [K, FilterValue | undefined][]).filter(
    (entry): entry is [K, FilterValue] => isActiveFilter(entry[1]),
  );
  const kept = rows.filter((row) =>
    active.every(([key, filter]) => {
      const column = columns[key];
      const read = column?.filterValue ?? column?.sortValue;
      return read ? matchesFilter(read(row), filter) : true;
    }),
  );
  const read = sort ? columns[sort.key]?.sortValue : undefined;
  if (!sort || !read) return kept;
  return kept
    .map((row, index) => ({ row, index, value: read(row) }))
    .sort((a, b) => compareCells(a.value, b.value, sort.dir) || a.index - b.index)
    .map(({ row }) => row);
}

// ─── Paginated lists ─────────────────────────────────────────────────────────────

/** The text of a text filter, or undefined. */
export const textOf = (filter: FilterValue | undefined) =>
  filter?.type === 'text' && filter.value.trim() ? filter.value.trim() : undefined;

/** The ticked values of an enum filter, or undefined. */
export const valuesOf = (filter: FilterValue | undefined) =>
  filter?.type === 'enum' && filter.values.length ? filter.values : undefined;

/** The bounds of a number filter. */
export const boundsOf = (filter: FilterValue | undefined) =>
  filter?.type === 'number' ? { min: filter.min, max: filter.max } : { min: undefined, max: undefined };

/** The bounds of a date filter as instants: the start of the first day, the end of the last one. */
export function instantsOf(filter: FilterValue | undefined): { from?: string; to?: string } {
  if (filter?.type !== 'date') return {};
  return {
    from: filter.from ? new Date(`${filter.from}T00:00:00`).toISOString() : undefined,
    to: filter.to ? new Date(`${filter.to}T23:59:59.999`).toISOString() : undefined,
  };
}

/** The same object without its undefined values (a clean query or body). */
export function compact<T extends Record<string, unknown>>(value: T): Partial<T> {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>;
}

/** A page of a paginated list with no row: what a list filter matching nothing gives, without asking the API. */
export const NO_ROWS = { data: [], meta: { total: 0, page: 1, totalPages: 1 } };
