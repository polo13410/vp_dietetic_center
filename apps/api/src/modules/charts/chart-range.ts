import { addDays } from '../../common/paris-time';

import type { TimeBucket } from './chart-source';

/** Copy of CHART_RANGE_PRESETS / resolveChartRange (@vp/types); chart-range.spec checks both agree. */
export const RANGE_PRESETS = ['month', 'last-month', '7d', '30d', '90d', 'year'] as const;

/** The days (both included) of a preset or of « from..to », seen on `today` (a Paris day); null when unknown. */
export function resolveRange(range: string, today: string): { from: string; to: string } | null {
  const month = `${today.slice(0, 7)}-01`;
  switch (range) {
    case 'month':
      return { from: month, to: today };
    case 'last-month': {
      const to = addDays(month, -1);
      return { from: `${to.slice(0, 7)}-01`, to };
    }
    case '7d':
    case '30d':
    case '90d':
      return { from: addDays(today, 1 - parseInt(range, 10)), to: today };
    case 'year':
      return { from: `${today.slice(0, 4)}-01-01`, to: today };
  }
  const [from, to, ...rest] = range.split('..');
  // A real calendar day only (« 2026-02-30 » is not one)
  const isDay = (d?: string) => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) && addDays(d, 0) === d;
  return isDay(from) && isDay(to) && !rest.length ? { from, to } : null;
}

/** Every step of a time axis over these days, as the query keys them (Paris time). */
export function timeBuckets(bucket: TimeBucket, from: string, to: string): string[] {
  const keys: string[] = [];
  if (bucket === 'month') {
    for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = addDays(`${m}-01`, 31).slice(0, 7)) keys.push(m);
    return keys;
  }
  // A week starts on the Monday on or before `from`
  const start = bucket === 'week' ? addDays(from, -((new Date(`${from}T00:00:00Z`).getUTCDay() + 6) % 7)) : from;
  for (let day = start; day <= to; day = addDays(day, bucket === 'week' ? 7 : 1)) {
    if (bucket === 'hour') for (let h = 0; h < 24; h++) keys.push(`${day}T${String(h).padStart(2, '0')}`);
    else keys.push(day);
  }
  return keys;
}
