/** The practice's time zone: invoice years, session days and the audit trail's days and hours are read there. */
export const PRACTICE_TIME_ZONE = 'Europe/Paris';

const dayFormat = new Intl.DateTimeFormat('fr-CA', {
  timeZone: PRACTICE_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** "2026-11-22": the calendar day in Paris. */
export function parisDay(date: Date): string {
  return dayFormat.format(date);
}

/** Midnight in Paris (UTC+1 in winter, UTC+2 in summer) of a day ("2026-11-22"), as an instant. */
export function parisStartOfDay(day: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  const utcMidnight = Date.UTC(year, month - 1, date);
  const summer = new Date(utcMidnight - 2 * 3600_000);
  return parisDay(summer) === day ? summer : new Date(utcMidnight - 3600_000);
}

export type ParisRange = { gte: Date; lt: Date };

/** Paris days ("2026-12-01", "2026-12-07"), both included, as instants: a Prisma or SQL range. */
export function parisDays(from: string, to: string): ParisRange {
  return { gte: parisStartOfDay(from), lt: parisStartOfDay(addDays(to, 1)) };
}

/** "2026-12-01" + 1 → "2026-12-02" (calendar days, no time zone involved). */
export function addDays(day: string, days: number): string {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, date + days)).toISOString().slice(0, 10);
}
