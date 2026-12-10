/**
 * The tables of the app and the columns each one can be sorted by: the whitelist of every sort
 * the API accepts, in a list query or in her saved preferences. A copy of TABLE_SORT_KEYS in
 * packages/types (the API cannot import that package at run time); table-sort.spec.ts checks
 * the two stay the same.
 */
export const TABLE_SORT_KEYS = {
  patients: ['name', 'age', 'bmi', 'phone', 'lastAppointmentAt', 'archivedAt'],
  appointments: ['startAt', 'patient', 'formula', 'type', 'duration', 'status'],
  audit: ['createdAt', 'user', 'action', 'entity', 'patientId', 'ipAddress', 'device'],
  invoices: ['number', 'issuedAt', 'patient', 'service', 'amount', 'status'],
  patientInvoices: ['number', 'issuedAt', 'service', 'amount', 'status'],
  payerInvoices: ['number', 'issuedAt', 'payer', 'period', 'amount', 'status'],
  sessions: ['sequence', 'date', 'formula', 'practice', 'payment', 'weight', 'bmi', 'bmrMj', 'bmrKcal'],
  users: ['name', 'email', 'role', 'status', 'twoFactor'],
} as const;

export type TableId = keyof typeof TABLE_SORT_KEYS;
export type TableSortKey<T extends TableId> = (typeof TABLE_SORT_KEYS)[T][number];
export type SortDir = 'asc' | 'desc';

export const TABLE_IDS = Object.keys(TABLE_SORT_KEYS) as TableId[];
export const SORT_DIRS: SortDir[] = ['asc', 'desc'];

export function isTableId(value: unknown): value is TableId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(TABLE_SORT_KEYS, value);
}

export function isTableSortKey<T extends TableId>(tableId: T, key: unknown): key is TableSortKey<T> {
  return typeof key === 'string' && (TABLE_SORT_KEYS[tableId] as readonly string[]).includes(key);
}

/** A saved sort, if it is still valid for that table (else null). */
export function validTableSort<T extends TableId>(
  tableId: T,
  value: unknown,
): { key: TableSortKey<T>; dir: SortDir } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { key, dir } = value as { key?: unknown; dir?: unknown };
  if (!isTableSortKey(tableId, key) || (dir !== 'asc' && dir !== 'desc')) return null;
  return { key, dir };
}
