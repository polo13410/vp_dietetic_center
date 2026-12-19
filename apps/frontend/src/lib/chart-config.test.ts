import { resolveChartRange } from '@vp/types';
import { describe, expect, it } from 'vitest';

import { parisDay } from './audit';
import { chartError, chartFromSearch, chartParams, chartToSearch, DEFAULT_CHART, timeLabel } from './chart-config';

const INFO = {
  label: 'Journal',
  metrics: [{ key: 'accesses', label: 'Accès' }],
  dimensions: [
    { key: 'ip', label: 'Adresse IP', filter: 'ips' },
    { key: 'user', label: 'Utilisateur', filter: 'userIds' },
  ],
};

describe('chart config in the URL', () => {
  it('writes what differs from the default only, and reads it back', () => {
    expect(chartToSearch(DEFAULT_CHART).toString()).toBe('');
    const chart = { source: 'audit', metric: 'patients', x: { dimension: 'ip' }, breakdown: 'user', range: '2026-11-01..2026-11-30' };
    const search = chartToSearch(chart, new URLSearchParams('userIds=u1'));
    expect(search.toString()).toBe('userIds=u1&metric=patients&x=ip&by=user&range=2026-11-01..2026-11-30');
    expect(chartFromSearch(search)).toEqual(chart);
    expect(chartFromSearch(new URLSearchParams('x=week&range=90d'))).toEqual({ ...DEFAULT_CHART, x: { time: 'week' }, range: '90d' });
  });

  it('drops what cannot be a key, keeps an unknown key for chartError to explain', () => {
    expect(chartFromSearch(new URLSearchParams('x=a.user_id&metric=1;drop&range=../../x'))).toEqual(DEFAULT_CHART);
    const unknown = chartFromSearch(new URLSearchParams('x=reason'));
    expect(unknown.x).toEqual({ dimension: 'reason' });
    expect(chartError(unknown, INFO)).toBe('L’axe « reason » n’existe pas.');
    expect(chartError({ ...DEFAULT_CHART, breakdown: 'ip' }, INFO)).toBeNull();
    expect(chartError({ ...DEFAULT_CHART, x: { dimension: 'ip' }, breakdown: 'ip' }, INFO)).toBe('La répartition doit être différente de l’axe X.');
    expect(chartError({ ...DEFAULT_CHART, range: '2026-02-30..2026-03-01' }, INFO)).toBe('La période « 2026-02-30..2026-03-01 » n’est pas reconnue.');
  });

  it('sends the chart with the filter', () => {
    expect(chartParams({ ...DEFAULT_CHART, breakdown: 'ip' }, { userIds: ['u1'] })).toEqual({
      userIds: ['u1'],
      source: 'audit',
      metric: 'accesses',
      x: 'day',
      breakdown: 'ip',
      range: '30d',
    });
  });

  it('labels time steps', () => {
    expect(timeLabel('day', '2026-12-01')).toBe('1 déc.');
    expect(timeLabel('hour', '2026-12-01T09')).toBe('1 déc. 9 h');
    expect(timeLabel('week', '2026-11-30', true)).toBe('semaine du 30 novembre');
    expect(timeLabel('month', '2026-12')).toBe('déc. 2026');
    // A key that is no date (the axis is changing) reads as before instead of throwing
    expect(timeLabel('day', 'user-1')).toBe('Invalid Date');
    expect(parisDay('pas une date')).toBe('Invalid Date');
  });
});

describe('chart periods', () => {
  // 23 h 30 UTC on 30 November is already 1 December in Paris
  const today = parisDay(new Date('2026-11-30T23:30:00Z'));

  it('reads presets on the Paris day', () => {
    expect(today).toBe('2026-12-01');
    expect(resolveChartRange('month', today)).toEqual({ from: '2026-12-01', to: '2026-12-01' });
    expect(resolveChartRange('last-month', today)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(resolveChartRange('7d', today)).toEqual({ from: '2026-11-25', to: '2026-12-01' });
    expect(resolveChartRange('year', today)).toEqual({ from: '2026-01-01', to: '2026-12-01' });
  });

  it('knows month lengths and leap years', () => {
    expect(resolveChartRange('last-month', '2028-03-15')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(resolveChartRange('last-month', '2027-01-01')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(resolveChartRange('90d', '2026-03-01')).toEqual({ from: '2025-12-02', to: '2026-03-01' });
    expect(resolveChartRange('2026-11-01..2026-11-30', today)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(resolveChartRange('2026-11-31..2026-12-01', today)).toBeNull();
    expect(resolveChartRange('soon', today)).toBeNull();
  });
});
