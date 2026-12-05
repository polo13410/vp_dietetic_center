import type {
  PatientImportDraftDto,
  PatientImportPreviewDto,
  PatientImportSessionDto,
  PatientImportWarningDto,
} from '@vp/types';

export type { PatientImportDraftDto, PatientImportPreviewDto, PatientImportSessionDto, PatientImportWarningDto };

/** The rows of her follow-up she left out of the import, by their index in the preview. */
export type RemovedSessions = ReadonlySet<number>;
const NONE: RemovedSessions = new Set();

/** The draft without the rows she left out. */
export const keptDraft = (draft: PatientImportDraftDto, removed: RemovedSessions = NONE): PatientImportDraftDto =>
  removed.size ? { ...draft, sessions: draft.sessions.filter((_, i) => !removed.has(i)) } : draft;

/** The files she can import: her Numbers files, or an Excel export of one. */
export const IMPORT_ACCEPT = '.numbers,.xlsx';
export const isImportFile = (name: string) => /\.(numbers|xlsx)$/i.test(name);

/**
 * What must be corrected before importing; an empty object when nothing. A session's error is
 * keyed by its row in the preview (`session-2`); the rows she left out are not checked.
 */
export function importErrors(draft: PatientImportDraftDto, removed: RemovedSessions = NONE): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!draft.firstName.trim()) errors.firstName = 'Indiquez le prénom.';
  if (!draft.lastName.trim()) errors.lastName = 'Indiquez le nom.';
  if (draft.age !== null && (!Number.isInteger(draft.age) || draft.age < 0 || draft.age > 120)) {
    errors.age = 'Un âge entre 0 et 120 ans.';
  }
  draft.sessions.forEach((s, i) => {
    if (!removed.has(i) && !/^\d{4}-\d{2}-\d{2}$/.test(s.date ?? '')) errors[`session-${i}`] = `${s.label} : indiquez la date.`;
  });
  return errors;
}

/**
 * The draft as the API takes it: trimmed, without the rows she left out, nor what the file held
 * for the dates it could not read. Every date is set: `importErrors` holds the import until then.
 */
export function importPayload(draft: PatientImportDraftDto, allowDuplicate: boolean, removed: RemovedSessions = NONE) {
  const clean = (value: string | null) => (value?.trim() ? value.trim() : null);
  return {
    ...draft,
    sessions: keptDraft(draft, removed).sessions.map(({ rawDate: _raw, ...session }) => ({ ...session, date: session.date ?? '' })),
    firstName: draft.firstName.trim(),
    lastName: draft.lastName.trim(),
    phone: clean(draft.phone),
    email: clean(draft.email),
    allowDuplicate,
  };
}

/**
 * The sessions in date order, with the ones whose date breaks her row order: a « Bilan » dated
 * after « Suivi 1 » is most likely a typo she corrects here.
 */
export function outOfOrder(sessions: PatientImportSessionDto[], removed: RemovedSessions = NONE): Set<number> {
  const flagged = new Set<number>();
  // The rows without a date, or left out, are passed over: their neighbours are compared
  let last: number | null = null;
  sessions.forEach((s, i) => {
    if (!s.date || removed.has(i)) return;
    const before = last === null ? null : sessions[last].date;
    if (last !== null && before && s.date < before) {
      flagged.add(last);
      flagged.add(i);
    }
    last = i;
  });
  return flagged;
}

/** « 3 séances, du 4 mars 2025 au 1er avril 2026 »-like count of what will be saved. */
export function importSummary(draft: PatientImportDraftDto): string {
  const n = draft.sessions.length;
  const sections = Object.values(draft.file).filter((v) => v?.trim()).length;
  const parts = [
    n === 0 ? 'aucune séance' : `${n} séance${n > 1 ? 's' : ''}`,
    `${sections} rubrique${sections > 1 ? 's' : ''} du dossier médical`,
  ];
  return parts.join(', ');
}

export const apiMessage = (error: unknown): string | undefined => {
  const message = (error as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message;
  return Array.isArray(message) ? message.join(' ') : message;
};
