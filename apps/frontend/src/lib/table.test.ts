import { describe, expect, it } from 'vitest';

import {
  applyTableView,
  compact,
  containsOf,
  dayOf,
  instantsOf,
  isActiveFilter,
  listFilterValue,
  matchesFilter,
  matchesNothing,
  nextSort,
} from './table';

describe('nextSort', () => {
  const byDate = { key: 'startAt', dir: 'asc' } as const;

  it('sorts another column ascending, then descending, then back to the default order', () => {
    const asc = nextSort<'appointments'>(byDate, byDate, 'patient');
    expect(asc).toEqual({ key: 'patient', dir: 'asc' });
    const desc = nextSort<'appointments'>(asc!, byDate, 'patient');
    expect(desc).toEqual({ key: 'patient', dir: 'desc' });
    expect(nextSort<'appointments'>(desc!, byDate, 'patient')).toBeNull();
  });

  it('on the default column, goes the other way then back to the default', () => {
    const desc = nextSort<'appointments'>(byDate, byDate, 'startAt');
    expect(desc).toEqual({ key: 'startAt', dir: 'desc' });
    expect(nextSort<'appointments'>(desc!, byDate, 'startAt')).toBeNull();
  });

  it('always changes the order shown, even when the default is descending', () => {
    const newest = { key: 'createdAt', dir: 'desc' } as const;
    const oldest = nextSort<'audit'>(newest, newest, 'createdAt');
    expect(oldest).toEqual({ key: 'createdAt', dir: 'asc' });
    expect(nextSort<'audit'>(oldest!, newest, 'createdAt')).toBeNull();
  });
});

describe('filters', () => {
  it('knows an empty filter does nothing', () => {
    expect(isActiveFilter(undefined)).toBe(false);
    expect(isActiveFilter({ type: 'text', value: '  ' })).toBe(false);
    expect(isActiveFilter({ type: 'enum', values: [] })).toBe(false);
    expect(isActiveFilter({ type: 'date' })).toBe(false);
    expect(isActiveFilter({ type: 'number', min: 0 })).toBe(true);
  });

  it('matches a text whatever its accents and case, word by word', () => {
    expect(matchesFilter('Élodie Dupont', { type: 'text', value: 'dupont elo' })).toBe(true);
    expect(matchesFilter('Élodie Dupont', { type: 'text', value: 'martin' })).toBe(false);
    expect(matchesFilter(null, { type: 'text', value: 'x' })).toBe(false);
  });

  it('matches an enum, a date range and a number range', () => {
    expect(matchesFilter('CASH', { type: 'enum', values: ['CASH', 'CARD'] })).toBe(true);
    expect(matchesFilter(['A', 'B'], { type: 'enum', values: ['B'] })).toBe(true);
    expect(matchesFilter('2026-03-10', { type: 'date', from: '2026-03-01', to: '2026-03-10' })).toBe(true);
    expect(matchesFilter('2026-03-11', { type: 'date', to: '2026-03-10' })).toBe(false);
    expect(matchesFilter(null, { type: 'date', from: '2026-03-01' })).toBe(false);
    expect(matchesFilter(25, { type: 'number', min: 18.5, max: 25 })).toBe(true);
    expect(matchesFilter(null, { type: 'number', min: 1 })).toBe(false);
  });

  it('reads the local day of an instant', () => {
    expect(dayOf('2026-03-10')).toBe('2026-03-10');
    expect(dayOf('not a date')).toBe('');
  });

  it('turns a day range into instants for the API', () => {
    const { from, to } = instantsOf({ type: 'date', from: '2026-03-01', to: '2026-03-31' });
    expect(new Date(from!).getDate()).toBe(1);
    expect(new Date(to!).getHours()).toBe(23);
    expect(instantsOf(undefined)).toEqual({});
    expect(compact({ a: 1, b: undefined })).toEqual({ a: 1 });
  });
});

describe('applyTableView', () => {
  const rows = [
    { id: '1', name: 'Bernard', amount: 50, method: 'CASH' },
    { id: '2', name: 'alice', amount: null, method: 'CARD' },
    { id: '3', name: 'Émile', amount: 50, method: 'CASH' },
    { id: '4', name: 'Chloé', amount: 10, method: 'CHECK' },
  ];
  const columns = {
    name: { sortValue: (r: (typeof rows)[number]) => r.name },
    amount: { sortValue: (r: (typeof rows)[number]) => r.amount },
    method: { sortValue: (r: (typeof rows)[number]) => r.method },
  };

  it('sorts text the French way, ignoring case and accents', () => {
    const sorted = applyTableView(rows, columns, { key: 'name', dir: 'asc' }, {});
    expect(sorted.map((r) => r.name)).toEqual(['alice', 'Bernard', 'Chloé', 'Émile']);
  });

  it('puts empty values last both ways, and keeps the incoming order for ties', () => {
    expect(applyTableView(rows, columns, { key: 'amount', dir: 'desc' }, {}).map((r) => r.id)).toEqual(['1', '3', '4', '2']);
    expect(applyTableView(rows, columns, { key: 'amount', dir: 'asc' }, {}).map((r) => r.id)).toEqual(['4', '1', '3', '2']);
  });

  it('keeps the rows every filter accepts', () => {
    const kept = applyTableView(rows, columns, null, {
      method: { type: 'enum', values: ['CASH', 'CHECK'] },
      amount: { type: 'number', min: 20 },
    });
    expect(kept.map((r) => r.id)).toEqual(['1', '3']);
  });
});

describe('list filter with a text', () => {
  const ips = ['2a01:cb15:4fb::1', '2a01:cb15:58d::2', '77.130.249.59'].map((v) => ({ value: v, label: v }));
  const statuses = [
    { value: 'PAID', label: 'Payée' },
    { value: 'DUE', label: 'À régler' },
  ];

  it('with nothing ticked, keeps every value whose label contains the text', () => {
    const filter = listFilterValue(ips, [], '2A01:CB15')!;
    expect(filter).toEqual({ type: 'enum', values: ['2a01:cb15:4fb::1', '2a01:cb15:58d::2'], text: '2A01:CB15' });
    expect(matchesFilter('2a01:cb15:58d::2', filter)).toBe(true);
    expect(matchesFilter('77.130.249.59', filter)).toBe(false);
    expect(containsOf(filter)).toBe('2A01:CB15');
  });

  it('reads the label, accents ignored, and gives back the values', () => {
    expect(listFilterValue(statuses, [], 'regler')).toEqual({ type: 'enum', values: ['DUE'], text: 'regler' });
  });

  it('lets ticked values win over the text, OR-ed together', () => {
    const filter = listFilterValue(ips, ['77.130.249.59'], '2a01')!;
    expect(filter).toEqual({ type: 'enum', values: ['77.130.249.59'] });
    expect(containsOf(filter)).toBeUndefined();
  });

  it('is off with neither text nor ticks', () => {
    expect(listFilterValue(ips, [], '  ')).toBeUndefined();
  });

  it('keeps every row out when the text matches no value', () => {
    const filter = listFilterValue(ips, [], 'zzz')!;
    expect(isActiveFilter(filter)).toBe(true);
    expect(matchesFilter('77.130.249.59', filter)).toBe(false);
    expect(matchesNothing({ ip: filter })).toBe(true);
    expect(matchesNothing({ ip: listFilterValue(ips, [], '77') })).toBe(false);
    expect(applyTableView([{ ip: '77.130.249.59' }], { ip: { sortValue: (r) => r.ip } }, null, { ip: filter })).toEqual([]);
  });
});
