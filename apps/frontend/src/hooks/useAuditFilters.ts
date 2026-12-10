import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';

import api from '../lib/api';
import { AUDIT_ACTIONS, AUDIT_ENTITIES, type AuditAction, type Column, patientRef } from '../lib/audit';
import {
  type AuditFilters,
  type AuditKey,
  CRITERION_KEYS,
  type Criterion,
  fromSearch,
  isIpFilter,
  toggleValue,
  toSearch,
} from '../lib/audit-filters';
import { type ChartConfig, chartFromSearch, chartToSearch } from '../lib/chart-config';
import { type ColumnFilterDef, type FilterValue, isActiveFilter, listFilter, valuesOf } from '../lib/table';

import { useUsers } from './useUsers';

export type AuditTab = 'surveillance' | 'journal';

/**
 * The filter of the audit page and its tab, held in the URL so that both tabs, a reload and a
 * shared link see the same. A text on the way (« 90.12. », a reference being typed) stays here
 * as a draft until it means a value: the URL only ever holds what the API takes. The journal's
 * chart is kept there too, next to the filter.
 */
export function useAuditFilters() {
  const [search, setSearch] = useSearchParams();
  const [drafts, setDrafts] = useState<AuditFilters>({});
  const tab: AuditTab = search.get('tab') === 'journal' ? 'journal' : 'surveillance';
  const chart = useMemo(() => chartFromSearch(search), [search]);

  // The URLs written here, oldest first: the router shows them a render later than the drafts
  const written = useRef<string[]>([]);
  const current = search.toString();
  useEffect(() => {
    const index = written.current.indexOf(current);
    if (index >= 0) written.current.splice(0, index + 1);
    // Another URL (back, a link): its filters, not the drafts typed for the old one
    else setDrafts({});
  }, [current]);

  const filters = useMemo(() => {
    const url = fromSearch(search);
    for (const key of CRITERION_KEYS) if (key in drafts) url[key] = drafts[key];
    return url;
  }, [search, drafts]);

  /** These filters (this tab, this chart) in the URL; replaced, not pushed: typing would flood the history. */
  const write = useCallback(
    (next: AuditFilters, nextTab: AuditTab = tab, nextChart: ChartConfig = chart) => {
      const params = chartToSearch(nextChart, toSearch(next));
      if (nextTab === 'journal') params.set('tab', nextTab);
      written.current.push(params.toString());
      setSearch(params, { replace: true });
    },
    [setSearch, tab, chart],
  );

  const setFilter = useCallback(
    (key: AuditKey, value: FilterValue | undefined) => {
      const next = { ...filters, [key]: isActiveFilter(value) ? value : undefined };
      // Other dates: the day picked within the old ones no longer applies
      if (key === 'createdAt') delete next.day;
      if (key !== 'createdAt' && key !== 'day') setDrafts((d) => ({ ...d, [key]: value }));
      write(next);
    },
    [filters, write],
  );

  return {
    filters,
    tab,
    setFilter,
    chart,
    setChart: (next: ChartConfig) => write(filters, tab, next),
    setTab: (next: string) => write(filters, next === 'journal' ? 'journal' : 'surveillance'),
    /** Adds the value to its criterion, or takes it out (a click on a chart, a name, a network) */
    toggle: (key: Criterion, value: string) => setFilter(key, toggleValue(filters[key], key, value)),
    /** The journal on these filters (the current ones by default) */
    showJournal: (next: AuditFilters = filters) => {
      setDrafts({});
      write(next, 'journal');
    },
    /** No filter, but those kept (the period, on the dashboard) */
    reset: (keep: AuditFilters = {}) => {
      setDrafts({});
      write(keep);
    },
    activeCount: Object.values(filters).filter((f) => isActiveFilter(f)).length,
  };
}

export type AuditFilterState = ReturnType<typeof useAuditFilters>;

/**
 * The criteria with their values to pick, from the reference tables: every user of the practice
 * (one without any entry can be picked: her figures show zero), the addresses and devices seen.
 */
export function useAuditCriteria(filters: AuditFilters) {
  const { data: users = [] } = useUsers();
  const { data: ipAddresses = [] } = useQuery({
    queryKey: ['audit-logs', 'ip-addresses'],
    queryFn: async () => (await api.get<string[]>('/audit-logs/ip-addresses')).data,
  });
  const { data: devices = [] } = useQuery({
    queryKey: ['audit-logs', 'devices'],
    queryFn: async () => (await api.get<{ id: string; label: string; user: string }[]>('/audit-logs/devices')).data,
  });

  const defs: Record<Column, ColumnFilterDef> = {
    createdAt: { type: 'date' },
    user: { type: 'enum', options: users.map((u) => ({ value: u.id, label: `${u.firstName} ${u.lastName}` })) },
    action: {
      type: 'enum',
      options: (Object.keys(AUDIT_ACTIONS) as AuditAction[]).map((a) => ({ value: a, label: AUDIT_ACTIONS[a].label })),
    },
    entity: { type: 'enum', options: Object.entries(AUDIT_ENTITIES).map(([value, label]) => ({ value, label })) },
    patientId: { type: 'text', placeholder: '#1a2b3c4d' },
    // A network typed or clicked on the dashboard is listed with the addresses, ticked
    ipAddress: {
      ...(listFilter([...ipAddresses, ...(valuesOf(filters.ipAddress) ?? [])], true) as Extract<ColumnFilterDef, { type: 'enum' }>),
      typed: { valid: isIpFilter, hint: 'Tapez une adresse (90.12.4.7) ou un réseau (90.12.4.0/24), ou cochez des adresses' },
    },
    device: { type: 'enum', options: devices.map((d) => ({ value: d.id, label: `${d.label} — ${d.user}` })) },
  };

  /** How a value of a criterion reads on a chip. */
  const labelOf = (key: Criterion, value: string) => {
    if (key === 'patientId') return patientRef(value);
    const def = defs[key];
    return (def.type === 'enum' && def.options.find((o) => o.value === value)?.label) || value;
  };

  return { defs, labelOf };
}
