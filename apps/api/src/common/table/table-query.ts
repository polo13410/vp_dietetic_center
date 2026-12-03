import { Transform } from 'class-transformer';

import type { SortDir } from './table-sort';

/** A number range filter, or null when neither bound is given. */
export function range(min?: number, max?: number): { gte?: number; lte?: number } | null {
  if (min === undefined && max === undefined) return null;
  return { ...(min !== undefined ? { gte: min } : {}), ...(max !== undefined ? { lte: max } : {}) };
}

/** A date range filter (ISO instants, both included), or null when neither bound is given. */
export function dateRange(from?: string, to?: string): { gte?: Date; lte?: Date } | null {
  if (!from && !to) return null;
  return { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) };
}

/** Whether a value is within the bounds; no value is never within a filter. */
export function inRange(value: number | null | undefined, min?: number, max?: number): boolean {
  if (value === null || value === undefined) return false;
  return (min === undefined || value >= min) && (max === undefined || value <= max);
}

export const flip = (dir: SortDir): SortDir => (dir === 'asc' ? 'desc' : 'asc');

/** A list query parameter given once (`?action=READ`) or several times: always an array. */
export const toArray = () =>
  Transform(({ value }) => (value === undefined || value === null || value === '' ? undefined : Array.isArray(value) ? value : [value]));
