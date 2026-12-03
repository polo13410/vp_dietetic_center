import { describe, expect, it } from 'vitest';

import { DRAFT, importSession as session } from '../test/import-fixtures';

import {
  importErrors,
  importPayload,
  importSummary,
  isImportFile,
  keptDraft,
  outOfOrder,
} from './patient-import';

describe('patient import', () => {
  it('takes her Numbers files and Excel exports only', () => {
    expect(isImportFile('Polo.numbers')).toBe(true);
    expect(isImportFile('Polo.XLSX')).toBe(true);
    expect(isImportFile('Polo.pdf')).toBe(false);
  });

  it('asks for both names, a sensible age and every date', () => {
    expect(importErrors(DRAFT)).toEqual({ firstName: 'Indiquez le prénom.' });
    expect(
      importErrors({ ...DRAFT, firstName: 'Paul', age: 300, sessions: [session('Suivi 3', '')] }),
    ).toEqual({ age: 'Un âge entre 0 et 120 ans.', 'session-0': 'Suivi 3 : indiquez la date.' });
  });

  it('asks for the date of a session the file had none for, unless she left it out', () => {
    const undated = { ...session('Suivi 1', ''), date: null, rawDate: 'à voir' };
    const draft = { ...DRAFT, firstName: 'Paul', sessions: [session('Bilan', '2025-08-18'), undated] };
    expect(importErrors(draft)).toEqual({ 'session-1': 'Suivi 1 : indiquez la date.' });
    expect(importErrors(draft, new Set([1]))).toEqual({});
  });

  it('sends the sessions she kept, without what the file held for their dates', () => {
    const draft = {
      ...DRAFT,
      sessions: [{ ...session('Bilan', '2025-08-18'), rawDate: null }, { ...session('Suivi 1', ''), date: null, rawDate: '?' }, session('Suivi 2', '2025-10-15')],
    };
    const payload = importPayload(draft, false, new Set([1]));
    expect(payload.sessions.map((s) => [s.label, s.date])).toEqual([
      ['Bilan', '2025-08-18'],
      ['Suivi 2', '2025-10-15'],
    ]);
    expect(payload.sessions[0]).not.toHaveProperty('rawDate');
    expect(keptDraft(draft).sessions).toHaveLength(3);
    expect(keptDraft(draft, new Set([0, 2])).sessions.map((s) => s.label)).toEqual(['Suivi 1']);
  });

  it('trims names and empties blank contact fields', () => {
    expect(importPayload({ ...DRAFT, firstName: ' Paul ' }, true)).toMatchObject({
      firstName: 'Paul',
      lastName: 'Polo',
      phone: '06',
      email: null,
      allowDuplicate: true,
    });
  });

  it('flags the two sessions around a date out of order', () => {
    expect([...outOfOrder(DRAFT.sessions)]).toEqual([0, 1]);
    expect(outOfOrder(DRAFT.sessions.slice(1)).size).toBe(0);
  });

  it('compares the sessions around one without a date, or left out', () => {
    const sessions = [session('Bilan', '2025-10-01'), { ...session('Suivi 1', ''), date: null }, session('Suivi 2', '2025-09-01')];
    expect([...outOfOrder(sessions)]).toEqual([0, 2]);
    expect([...outOfOrder(DRAFT.sessions, new Set([0]))]).toEqual([]);
    expect([...outOfOrder(DRAFT.sessions, new Set([1]))]).toEqual([0, 2]);
  });

  it('says what will be saved', () => {
    expect(importSummary(DRAFT)).toBe('3 séances, 1 rubrique du dossier médical');
    expect(importSummary({ ...DRAFT, sessions: [], file: {} })).toBe('aucune séance, 0 rubrique du dossier médical');
  });
});
