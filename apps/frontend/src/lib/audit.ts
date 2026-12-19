/** The audit trail as returned by the API, with French labels. */
import type { TableSortKey } from '@vp/types';

import type { BadgeTone } from '../components/shared/StatusBadge';

import api from './api';
import { saveFile } from './download';

export type Column = TableSortKey<'audit'>;

export interface AuditEntry {
  id: string;
  action: AuditAction;
  entity: string;
  entityId: string | null;
  patientId: string | null;
  ipAddress: string | null;
  deviceId: string | null;
  deviceLabel: string;
  createdAt: string;
  user: { id: string; firstName: string; lastName: string; email?: string; role: string };
}

export type AuditAction = 'READ' | 'CREATE' | 'UPDATE' | 'DELETE' | 'LOGIN' | 'LOGOUT' | 'EXPORT' | 'LOGIN_FAILED';

export const AUDIT_ACTIONS: Record<AuditAction, { label: string; tone: BadgeTone }> = {
  READ: { label: 'Consultation', tone: 'neutral' },
  CREATE: { label: 'Création', tone: 'success' },
  UPDATE: { label: 'Modification', tone: 'info' },
  DELETE: { label: 'Suppression', tone: 'danger' },
  EXPORT: { label: 'Téléchargement', tone: 'warning' },
  LOGIN: { label: 'Connexion', tone: 'neutral' },
  LOGOUT: { label: 'Déconnexion', tone: 'neutral' },
  LOGIN_FAILED: { label: 'Échec de connexion', tone: 'danger' },
};

export const AUDIT_ENTITIES: Record<string, string> = {
  patient: 'Dossier patient',
  consultation: 'Séance',
  measurement: 'Mesure',
  file_entry: 'Dossier médical',
  life_event: 'Événement de vie',
  gp_report: 'Compte rendu au médecin',
  document: 'Document',
  appointment: 'Rendez-vous',
  user: 'Compte',
  session: 'Session',
  preferences: 'Préférences d’affichage',
  security_signal: 'Signal de sécurité',
  audit_log: 'Journal d’accès',
  chart: 'Graphique',
};

/** A patient shown as a reference, not a name (the admin does not see patients' identities). */
export const patientRef = (id: string | null) => (id ? `#${id.slice(0, 8)}` : '—');

export type SignalLevel = 'high' | 'review' | 'info';
export type SignalRule =
  | 'failed_2fa'
  | 'volume'
  | 'new_device'
  | 'new_network'
  | 'off_hours'
  | 'device_mismatch'
  | 'two_networks'
  | 'account_change';

/** What each rule watches, in a few words (history, headings). */
export const SIGNAL_RULES: Record<SignalRule, string> = {
  failed_2fa: 'Codes refusés',
  volume: 'Beaucoup de dossiers ouverts',
  new_device: 'Nouvel appareil',
  device_mismatch: 'Appareil incohérent',
  two_networks: 'Deux réseaux à la fois',
  new_network: 'Nouveau réseau',
  off_hours: 'Heure inhabituelle',
  account_change: 'Compte modifié',
};

// One formatter for every call: toLocaleDateString builds one each time
const parisDays = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' });

/** The day (YYYY-MM-DD) of an instant in Paris, as the API counts days. */
export const parisDay = (date: string | Date) => {
  const d = new Date(date);
  return Number.isNaN(d.getTime()) ? String(d) : parisDays.format(d);
};

/** A security signal as listed by GET /audit-logs/signals (dates as ISO strings). */
export interface SecuritySignal {
  key: string;
  rule: SignalRule;
  level: SignalLevel;
  userId: string;
  at: string;
  value?: number;
  usual?: number;
  detail?: string;
  acknowledged: boolean;
  user: { id: string; firstName: string; lastName: string };
}

/** A row of GET /audit-logs/signals/history. */
export interface SignalHistoryEntry {
  id: string;
  createdAt: string;
  action: AuditAction;
  entity: string;
  entityId: string | null;
  user: { id: string; firstName: string; lastName: string };
  ipAddress: string | null;
  network: string | null;
  deviceLabel: string;
}

type Total = { value: number; previous: number; delta: number | null };

/** GET /audit-logs/stats (see apps/api/src/modules/audit/stats.ts). */
export interface AuditStats {
  period: { from: string; to: string; previousFrom: string; previousTo: string };
  totals: Record<'accesses' | 'patients' | 'exports' | 'logins' | 'failedLogins', Total>;
  perDay: { day: string; counts: Partial<Record<AuditAction, number>> }[];
  /** 168 counts, index = weekday (Monday 0) × 24 + hour, Paris time */
  heatmap: number[];
  users: {
    id: string;
    name: string;
    accesses: number;
    patients: number;
    lastLogin: string | null;
    networks: { network: string; ips: string[]; accesses: number }[];
    devices: { id: string | null; label: string; accesses: number; firstSeen: string; lastSeen: string }[];
  }[];
  networks: {
    network: string;
    ips: string[];
    users: { id: string; name: string }[];
    accesses: number;
    firstSeen: string;
    lastSeen: string;
    isNew: boolean;
  }[];
  topPatients: { ref: string; patientId: string; accesses: number; users: number }[];
}

// FileReader rather than Blob.text(), which jsdom (tests) lacks
const readText = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });

/** The journal as a CSV file; the API refuses it (400, French message) above 10 000 rows. */
export async function downloadAuditCsv(params: Record<string, unknown>) {
  try {
    const { data } = await api.get<Blob>('/audit-logs/export', {
      params,
      paramsSerializer: { indexes: null },
      responseType: 'blob',
    });
    saveFile(data, 'journal-acces.csv');
  } catch (err) {
    // With responseType blob an error body is a Blob: read the message out of it
    const response = (err as { response?: { data?: unknown } }).response;
    if (response?.data instanceof Blob) {
      try {
        response.data = JSON.parse(await readText(response.data));
      } catch {
        /* not JSON: the generic message applies */
      }
    }
    throw err;
  }
}
