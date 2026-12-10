import { describe, expect, it } from 'vitest';

import { niceScale } from '../../lib/chart-config';

import { heatmapRows } from './HourHeatmap';

describe('niceScale', () => {
  it('rounds the top up to 1, 2 or 5 × 10ⁿ steps', () => {
    expect(niceScale(0)).toEqual([0]);
    expect(niceScale(3)).toEqual([0, 1, 2, 3]);
    expect(niceScale(155)).toEqual([0, 50, 100, 150, 200]);
    expect(niceScale(8)).toEqual([0, 2, 4, 6, 8]);
  });
});

describe('heatmapRows', () => {
  const heatmap = Array.from({ length: 168 }, (_, i) => i);

  it('gives one row per date up to 7 days, the last day last', () => {
    const rows = heatmapRows(heatmap, ['2026-12-08', '2026-12-09', '2026-12-10']);
    expect(rows.map((r) => r.day)).toEqual(['2026-12-08', '2026-12-09', '2026-12-10']);
    // Thursday 10 December: weekday 3
    expect(rows[2].totals[0]).toBe(3 * 24);
  });

  it('beyond 7 days, gives the weekdays ending on the last day, with how many of each', () => {
    const days = Array.from({ length: 10 }, (_, i) => `2026-12-${String(i + 1).padStart(2, '0')}`);
    const rows = heatmapRows(heatmap, days);
    expect(rows.map((r) => r.key)).toEqual(['vendredi', 'samedi', 'dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi']);
    // 1–10 December 2026: two Tuesdays, Wednesdays and Thursdays, one of the others
    expect(rows.map((r) => r.occurrences)).toEqual([1, 1, 1, 1, 2, 2, 2]);
  });
});
