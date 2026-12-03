import { TABLE_SORT_KEYS as SHARED_KEYS } from '@vp/types';
import { describe, expect, it } from 'vitest';

import { isTableId, isTableSortKey, TABLE_SORT_KEYS, validTableSort } from './table-sort';

describe('table sort whitelist', () => {
  it('is the same as the one the frontend uses', () => {
    expect(TABLE_SORT_KEYS).toEqual(SHARED_KEYS);
  });

  it('knows its tables only', () => {
    expect(isTableId('patients')).toBe(true);
    expect(isTableId('constructor')).toBe(false);
    expect(isTableId('__proto__')).toBe(false);
    expect(isTableId(3)).toBe(false);
  });

  it('accepts a listed column only', () => {
    expect(isTableSortKey('patients', 'name')).toBe(true);
    expect(isTableSortKey('patients', 'startAt')).toBe(false);
    expect(isTableSortKey('patients', 'deletedAt')).toBe(false);
    expect(isTableSortKey('patients', { name: 'asc' })).toBe(false);
  });

  it('keeps a saved sort only while it is valid', () => {
    expect(validTableSort('audit', { key: 'createdAt', dir: 'desc' })).toEqual({ key: 'createdAt', dir: 'desc' });
    expect(validTableSort('audit', { key: 'createdAt', dir: 'up' })).toBeNull();
    expect(validTableSort('audit', { key: 'metadata', dir: 'asc' })).toBeNull();
    expect(validTableSort('audit', ['createdAt', 'asc'])).toBeNull();
    expect(validTableSort('audit', null)).toBeNull();
  });
});
