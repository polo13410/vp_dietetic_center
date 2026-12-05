import { describe, expect, it } from 'vitest';

import { DayCell, readDay } from './read-day';

const TODAY = new Date(Date.UTC(2026, 10, 27));
const day = (value: DayCell) => readDay(value, TODAY)?.day ?? null;

describe('readDay', () => {
  it.each<[string, DayCell, string]>([
    // Typed day first, with any separator
    ['slashes', '18/08/2025', '2025-08-18'],
    ['two-digit year', '18/08/25', '2025-08-18'],
    ['one-digit day and month', '1/4/2025', '2025-04-01'],
    ['dots', '18.08.2025', '2025-08-18'],
    ['dashes', '18-08-2025', '2025-08-18'],
    ['spaces', '18 08 2025', '2025-08-18'],
    ['mixed separators and extra spaces', '  18 / 08.2025 ', '2025-08-18'],
    ['a time after it', '18/08/2025 14:30', '2025-08-18'],
    ['« à 14h30 » after it', '18/08/2025 à 14h30', '2025-08-18'],
    // ISO
    ['ISO', '2025-08-18', '2025-08-18'],
    ['ISO with a time', '2025-08-18T10:30:00', '2025-08-18'],
    ['ISO with a time and a zone: the day as written', '2025-08-18T23:30:00+02:00', '2025-08-18'],
    ['ISO with a space before the time', '2025-08-18 08:00', '2025-08-18'],
    ['year first with slashes', '2025/08/18', '2025-08-18'],
    // Month names
    ['abbreviated month with its dot', '1 janv. 2025', '2025-01-01'],
    ['weekday and short month', 'lun 01 jan 2025', '2025-01-01'],
    ['weekday with a dot and a comma', 'Mer., 1 janvier 2025', '2025-01-01'],
    ['« 1er » and a full weekday', 'lundi 1er mars 2021', '2021-03-01'],
    ['« 1er », accented short month, two-digit year', '1er fév 25', '2025-02-01'],
    ['capitals and accents', '01 Février 2025', '2025-02-01'],
    ['month without its accent', '15 aout 2025', '2025-08-15'],
    ['month in capitals', '15 AOÛT 2025', '2025-08-15'],
    ['« sept. »', '2 sept. 2024', '2024-09-02'],
    ['« juil »', '14 juil 2024', '2024-07-14'],
    ['« déc »', '24 déc. 2024', '2024-12-24'],
    ['« mar » for March', '3 mar 2025', '2025-03-03'],
    ['« le » before it', 'le 3 mars 2025', '2025-03-03'],
    ['dashes around a month name', '3-mars-2025', '2025-03-03'],
    // Two-digit years: in the 2000s unless after this year
    ['this year', '01/01/26', '2026-01-01'],
    ['a year to come is in the 1900s', '01/01/27', '1927-01-01'],
    ['2000', '01/01/00', '2000-01-01'],
    // Leap years
    ['29 February of a leap year', '29/02/2024', '2024-02-29'],
  ])('%s: « %s »', (_, value, expected) => {
    expect(day(value)).toBe(expected);
  });

  it.each<[string, DayCell]>([
    ['31 February', '31/02/2025'],
    ['29 February out of a leap year', '29/02/2025'],
    ['month 13', '12/13/2025'],
    ['day 0', '00/01/2025'],
    ['day and month only', '18/08'],
    ['a three-digit year', '18/08/202'],
    ['a year out of range', '18/08/1850'],
    ['an ambiguous month name', '3 jui 2025'],
    ['an unknown month', '3 brumaire 2025'],
    ['an unknown word before it', 'env. 18/08/2025'],
    ['words', 'à voir'],
    ['blank', '   '],
    ['an impossible ISO date', '2025-02-30'],
    ['empty', null],
    ['undefined', undefined],
    ['a boolean', true],
    ['an invalid date', new Date(Number.NaN)],
    ['a price', 60],
    ['a weight', 82.5],
    ['a serial number too large', 99_999],
    ['infinity', Number.POSITIVE_INFINITY],
  ])('no date for %s', (_, value) => {
    expect(readDay(value, TODAY)).toBeNull();
  });

  it('takes date cells on their nearest UTC midnight, wherever they were read', () => {
    expect(day(new Date(Date.UTC(2025, 7, 18)))).toBe('2025-08-18');
    // Midnight in Paris (summer time) read as UTC
    expect(day(new Date(Date.UTC(2025, 7, 17, 22)))).toBe('2025-08-18');
    expect(day(new Date(Date.UTC(2025, 7, 18, 2)))).toBe('2025-08-18');
  });

  it('reads Excel serial numbers, a time of day aside', () => {
    expect(day(45_887)).toBe('2025-08-18');
    expect(day(45_887.75)).toBe('2025-08-18');
    expect(day(18_264)).toBe('1950-01-01');
    expect(day(73_050)).toBe('2099-12-31');
    expect(day(73_051)).toBeNull();
    expect(day(18_263)).toBeNull();
  });

  it('keeps a date whose weekday is not the one written, and says which was written', () => {
    expect(readDay('mardi 1er mars 2021', TODAY)).toEqual({ day: '2021-03-01', writtenWeekday: 'mardi' });
    expect(readDay('lundi 1er mars 2021', TODAY)).toEqual({ day: '2021-03-01' });
    expect(readDay('sam. 18/08/2025', TODAY)).toEqual({ day: '2025-08-18', writtenWeekday: 'samedi' });
  });

  it('decides the century of a two-digit year from today', () => {
    expect(readDay('01/01/27', new Date(Date.UTC(2027, 0, 1)))?.day).toBe('2027-01-01');
  });
});
