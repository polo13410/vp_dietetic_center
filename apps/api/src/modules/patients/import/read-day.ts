/**
 * The day of a date cell of her files, however it was typed: a date cell, a serial number (an
 * Excel cell without a date format), or text (« 18/08/25 », « 18.08.2025 », « 2025-08-18 »,
 * « lundi 1er mars 2025 », « 1 janv. 2025 »…). Always day first, the French way. Pure: no locale,
 * no time zone, `today` only decides the century of a two-digit year.
 */

export type DayCell = string | number | boolean | Date | null | undefined;

export interface ReadDay {
  /** YYYY-MM-DD */
  day: string;
  /** The weekday written with the date when it is not the date's (« lundi » for a Tuesday) */
  writtenWeekday?: string;
}

const MS_PER_DAY = 86_400_000;

/** Excel's day 0 (its serial numbers count from 30/12/1899, with the 1900 leap-year bug) */
const EXCEL_EPOCH = Date.UTC(1899, 11, 30);
/** Serial numbers taken for dates: 01/01/1950 to 31/12/2099, nothing like a price or a weight */
const SERIAL_MIN = 18_264;
const SERIAL_MAX = 73_050;

const MONTHS = [
  'janvier',
  'fevrier',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'aout',
  'septembre',
  'octobre',
  'novembre',
  'decembre',
];
/** Sunday first, like getUTCDay() */
export const WEEKDAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

/** The one name of `names` that `word` starts (3 letters at least: « janv », « fév », « sept »). */
function nameIndex(names: string[], word: string): number | null {
  if (word.length < 3) return null;
  const found = names.flatMap((name, i) => (name.startsWith(word) ? [i] : []));
  return found.length === 1 ? found[0] : null;
}

/** Lower case, no accents, single spaces. */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const iso = (date: Date) => date.toISOString().slice(0, 10);

/** The day of these numbers, or null when there is none (31/02, month 13). */
function real(year: number, month: number, day: number): string | null {
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? iso(date) : null;
}

/**
 * The calendar day of a date cell. Numbers gives midnight UTC, an Excel file midnight in the
 * time zone of the machine that read it: the nearest UTC midnight is the day in both cases.
 */
export function cellDay(date: Date): string {
  return iso(new Date(Math.round(date.getTime() / MS_PER_DAY) * MS_PER_DAY));
}

/** A two-digit year is in the 2000s, unless that is after this year: then the 1900s. */
function fullYear(digits: string, today: Date): number {
  const y = Number(digits);
  if (digits.length !== 2) return y;
  return 2000 + y > today.getUTCFullYear() ? 1900 + y : 2000 + y;
}

/** The day of the cell, null when it holds no date that can be read without guessing. */
export function readDay(value: DayCell, today: Date = new Date()): ReadDay | null {
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : { day: cellDay(value) };
  if (typeof value === 'number') {
    const serial = Math.floor(value);
    if (!Number.isFinite(serial) || serial < SERIAL_MIN || serial > SERIAL_MAX) return null;
    return { day: iso(new Date(EXCEL_EPOCH + serial * MS_PER_DAY)) };
  }
  if (typeof value !== 'string') return null;
  return readText(value, today);
}

function readText(value: string, today: Date): ReadDay | null {
  let input = plain(value);
  if (!input) return null;

  // ISO, possibly with a time (« 2025-08-18T10:30:00Z »): the day as written, whatever the zone
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[t ]\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:z|[+-]\d{2}:?\d{2})?)?$/.exec(input);
  if (isoMatch) {
    const day = real(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]));
    return day ? { day } : null;
  }

  // « le lundi 1er mars 2025 », « lun. 01 jan 2025 »: the weekday is only checked
  input = input.replace(/^le /, '');
  let weekday: number | null = null;
  const lead = /^([a-z]+)\.?,? (?=\d)/.exec(input);
  if (lead) {
    weekday = nameIndex(WEEKDAYS, lead[1]);
    if (weekday === null) return null;
    input = input.slice(lead[0].length);
  }

  // A time after the date (« 18/08/2025 14:30 », « 18/08/2025 à 14h30 ») is left out
  input = input.replace(/,? (?:a )?\d{1,2} ?[h:] ?\d{0,2}(?::\d{2})?$/, '');

  const parts = input
    .replace(/^(\d{1,2}) ?er\b/, '$1')
    .split(/[\s/.,-]+/)
    .filter(Boolean);
  if (parts.length !== 3) return null;
  const [first, second, third] = parts;

  let day: string | null;
  if (/^\d{4}$/.test(first) && /^\d{1,2}$/.test(second) && /^\d{1,2}$/.test(third)) {
    // « 2025/08/18 »: the year first is never ambiguous
    day = real(Number(first), Number(second), Number(third));
  } else {
    if (!/^\d{1,2}$/.test(first) || !/^(\d{2}|\d{4})$/.test(third)) return null;
    const named = nameIndex(MONTHS, second);
    const month = /^\d{1,2}$/.test(second) ? Number(second) : named === null ? null : named + 1;
    if (month === null) return null;
    day = real(fullYear(third, today), month, Number(first));
  }
  if (!day) return null;

  if (weekday !== null && new Date(`${day}T00:00:00Z`).getUTCDay() !== weekday) {
    return { day, writtenWeekday: WEEKDAYS[weekday] };
  }
  return { day };
}
