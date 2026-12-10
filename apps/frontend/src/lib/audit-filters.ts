/**
 * The one filter of the audit page, shared by the dashboard, the journal and its export, and kept
 * in the URL. Its keys are the journal's columns, plus the day picked on the dashboard (a narrower
 * date). The values of a criterion are OR'ed, the criteria AND'ed, as the API does.
 */
import { format, parseISO, subDays } from 'date-fns';

import { AUDIT_ACTIONS, type Column, parisDay } from './audit';
import { type FilterValue, type Filters, instantsOf, textOf, valuesOf } from './table';

export type AuditKey = Column | 'day';
export type AuditFilters = Filters<AuditKey>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REF = /^[0-9a-f-]{1,36}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const V4 = /^((25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(25[0-5]|2[0-4]\d|1?\d?\d)$/;

/** The browser's URL parser knows IPv6 (« [2a01:cb15::1] »); it throws on anything else. */
function isV6(ip: string) {
  try {
    return ip.includes(':') && /^[0-9a-f.:]+$/i.test(ip) && !!new URL(`http://[${ip}]`);
  } catch {
    return false;
  }
}

/**
 * One address or a network (CIDR), as the API takes it: IPv4 from /8, IPv6 from /16
 * (see apps/api/src/modules/audit/audit-filter.ts).
 */
export function isIpFilter(text: string): boolean {
  const [ip, bits, ...rest] = text.split('/');
  const [min, max] = V4.test(ip) ? [8, 32] : isV6(ip) ? [16, 128] : [];
  if (min === undefined || rest.length) return false;
  return bits === undefined || (/^\d{1,3}$/.test(bits) && Number(bits) >= min && Number(bits) <= max!);
}

/**
 * The criteria: label, parameter (the same in the URL and the API) and what a value may be (a
 * URL is typed or pasted: anything else is dropped). Their values to pick come from reference
 * tables (useAuditCriteria). A new criterion: an entry here, a DTO field and a line of SQL.
 */
export const CRITERIA = {
  user: { label: 'Utilisateur', param: 'userIds', valid: (v: string) => UUID.test(v) },
  action: { label: 'Action', param: 'actions', valid: (v: string) => v in AUDIT_ACTIONS },
  entity: { label: 'Sur', param: 'entities', valid: (v: string) => /^[a-z_]{1,40}$/.test(v) },
  // A text filter: only a reference goes out, never a name typed by mistake
  patientId: { label: 'Dossier', param: 'patientRef', valid: (v: string) => REF.test(v) },
  ipAddress: { label: 'Adresse IP', param: 'ips', valid: isIpFilter },
  device: { label: 'Appareil', param: 'deviceIds', valid: (v: string) => UUID.test(v) },
} as const;

export type Criterion = keyof typeof CRITERIA;
export const CRITERION_KEYS = Object.keys(CRITERIA) as Criterion[];

/** The values of a criterion that may go out. */
export function valuesFor(filters: AuditFilters, key: Criterion): string[] {
  const values = key === 'patientId' ? [textOf(filters.patientId)?.replace(/^#/, '') ?? ''] : (valuesOf(filters[key]) ?? []);
  return values.filter(CRITERIA[key].valid);
}

/** The criteria as API parameters (the dates aside: instants for the journal, days for the dashboard). */
export function criteriaParams(filters: AuditFilters): Record<string, string | string[]> {
  const params: Record<string, string | string[]> = {};
  for (const key of CRITERION_KEYS) {
    const values = valuesFor(filters, key);
    if (values.length) params[CRITERIA[key].param] = key === 'patientId' ? values[0] : values;
  }
  return params;
}

/** The last `days` days, today (Paris) included. */
export function lastDays(days: number) {
  const to = parisDay(new Date());
  return { from: format(subDays(parseISO(to), days - 1), 'yyyy-MM-dd'), to };
}

/** The period of the page: the dates chosen, else the last 30 days (both tabs show the same). */
export function periodOf(filters: AuditFilters): { from: string; to: string } {
  const chosen = filters.createdAt?.type === 'date' ? filters.createdAt : { from: undefined, to: undefined };
  const standard = lastDays(30);
  return { from: chosen.from ?? standard.from, to: chosen.to ?? standard.to };
}

/** The journal's dates: the day picked on the dashboard, else the period. */
export function journalDates(filters: AuditFilters): FilterValue {
  const day = filters.day?.type === 'date' ? filters.day.from : undefined;
  return { type: 'date', ...(day ? { from: day, to: day } : periodOf(filters)) };
}

/** What the journal and its export send: the criteria, the dates as instants. */
export const journalParams = (filters: AuditFilters) => ({ ...criteriaParams(filters), ...instantsOf(journalDates(filters)) });

/** The filter as URL parameters: ids, actions, references, addresses and days only. */
export function toSearch(filters: AuditFilters): URLSearchParams {
  const search = new URLSearchParams();
  for (const [param, value] of Object.entries(criteriaParams(filters)))
    for (const v of [value].flat()) search.append(param, v);
  const period = filters.createdAt?.type === 'date' ? filters.createdAt : { from: undefined, to: undefined };
  if (period.from) search.set('from', period.from);
  if (period.to) search.set('to', period.to);
  if (filters.day?.type === 'date' && filters.day.from) search.set('day', filters.day.from);
  return search;
}

/** The filter of a URL; values it cannot hold are dropped. */
export function fromSearch(search: URLSearchParams): AuditFilters {
  const filters: AuditFilters = {};
  for (const key of CRITERION_KEYS) {
    const values = search.getAll(CRITERIA[key].param).filter(CRITERIA[key].valid);
    if (values.length) filters[key] = key === 'patientId' ? { type: 'text', value: values[0] } : { type: 'enum', values };
  }
  const day = (param: string) => {
    const value = search.get(param);
    return value && DAY.test(value) ? value : undefined;
  };
  const [from, to, picked] = [day('from'), day('to'), day('day')];
  if (from || to) filters.createdAt = { type: 'date', ...(from && { from }), ...(to && { to }) };
  if (picked) filters.day = { type: 'date', from: picked, to: picked };
  return filters;
}

/** The criterion with this value added, or taken out when it is there (a file reference: one at a time). */
export function toggleValue(filter: FilterValue | undefined, key: Criterion, value: string): FilterValue | undefined {
  if (key === 'patientId') return textOf(filter) === value ? undefined : { type: 'text', value };
  const values = valuesOf(filter) ?? [];
  return { type: 'enum', values: values.includes(value) ? values.filter((v) => v !== value) : [...values, value] };
}
