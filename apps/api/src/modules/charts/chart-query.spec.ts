import { ForbiddenException } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import { CHART_RANGE_PRESETS, resolveChartRange } from '@vp/types';
import { describe, expect, it } from 'vitest';

import { AuditFilterDto, auditFilterSql } from '../audit/audit-filter';

import { CHART_SOURCES, parseChart } from './chart-query';
import { RANGE_PRESETS, resolveRange, timeBuckets } from './chart-range';
import { aggregateSql, type ChartSource, checkSource } from './chart-source';

const TODAY = '2026-12-10';
const base = { source: 'audit', metric: 'accesses', x: 'day', range: '30d' };
const parse = (query: Record<string, unknown>) => parseChart({ ...base, ...query }, TODAY);
const messageOf = (query: Record<string, unknown>) => {
  try {
    parse(query);
  } catch (e) {
    return [(e as { getResponse(): { message: string | string[] } }).getResponse().message].flat().join(' ');
  }
  return 'no error';
};

describe('chart query', () => {
  it('reads a time axis, a dimension, a breakdown, a period and the source’s filter', () => {
    const q = parse({ breakdown: 'ip', userIds: '2c9d4e6f-1a2b-4c3d-8e9f-0a1b2c3d4e5f' });
    expect(q).toMatchObject({
      sourceId: 'audit',
      metric: 'accesses',
      x: { time: 'day' },
      breakdown: 'ip',
      range: { from: '2026-11-11', to: '2026-12-10' },
      filter: { userIds: ['2c9d4e6f-1a2b-4c3d-8e9f-0a1b2c3d4e5f'] },
    });
    expect(parse({ x: 'ip', range: '2026-11-01..2026-11-30' })).toMatchObject({ x: { dimension: 'ip' }, range: { from: '2026-11-01', to: '2026-11-30' } });
  });

  it('refuses what the source does not know, and unknown parameters', () => {
    expect(messageOf({ source: 'patients' })).toContain('Source de données inconnue.');
    expect(messageOf({ metric: 'reason' })).toBe('Mesure inconnue.');
    expect(messageOf({ metric: 'constructor' })).toBe('Mesure inconnue.');
    expect(messageOf({ x: 'reason' })).toBe('Axe X inconnu.');
    expect(messageOf({ x: 'a.user_id' })).toBe('Axe X inconnu.');
    expect(messageOf({ breakdown: 'toString' })).toBe('Répartition inconnue.');
    expect(messageOf({ x: 'ip', breakdown: 'ip' })).toBe('La répartition doit être différente de l’axe X.');
    expect(messageOf({ range: 'forever' })).toBe('Période inconnue.');
    expect(messageOf({ range: '2026-02-30..2026-03-01' })).toBe('Période inconnue.');
    expect(messageOf({ range: '2026-12-01..2026-11-01' })).toBe('La fin de la période précède son début.');
    expect(messageOf({ range: '2025-01-01..2026-12-01' })).toBe('La période ne peut pas dépasser 366 jours.');
    expect(messageOf({ x: 'hour' })).toContain('Trop de barres');
    expect(messageOf({ x: 'hour', range: '7d' })).toBe('no error');
    expect(messageOf({ ips: '1.2.3.4/1' })).toContain('Adresse IP ou réseau non reconnu');
    expect(messageOf({ patientName: 'Dupont' })).toContain('property patientName should not exist');
    expect(messageOf({ metric: undefined })).toBe('Mesure inconnue.');
  });

  it('is for admins only on the audit trail', () => {
    expect(() => CHART_SOURCES.audit.rows({ id: 'u', role: UserRole.PRATICIENNE })).toThrow(ForbiddenException);
    expect(() => CHART_SOURCES.audit.rows({ id: 'u', role: UserRole.ASSISTANTE })).toThrow(ForbiddenException);
    expect(CHART_SOURCES.audit.rows({ id: 'u', role: UserRole.ADMIN }).sql).toBe('TRUE');
  });

  it('scopes the practice’s sources as PatientAccessService does; admins see no patient data', () => {
    const rows = (source: string, role: UserRole) => CHART_SOURCES[source].rows({ id: 'me', role });
    for (const source of ['appointments', 'measurements', 'invoices']) {
      expect(rows(source, UserRole.PRATICIENNE).values).toEqual(['me']);
      expect(() => rows(source, UserRole.ADMIN)).toThrow(ForbiddenException);
    }
    // An assistant schedules for everyone; the files and the invoices are the practitioner's
    expect(rows('appointments', UserRole.ASSISTANTE).sql).toBe('TRUE');
    expect(() => rows('measurements', UserRole.ASSISTANTE)).toThrow(ForbiddenException);
    expect(() => rows('invoices', UserRole.ASSISTANTE)).toThrow(ForbiddenException);
  });

  it('takes no filter parameter on the practice’s sources', () => {
    const q = { source: 'appointments', metric: 'appointments', x: 'status', range: '30d' };
    expect(parseChart(q, TODAY).x).toEqual({ dimension: 'status' });
    expect(() => parseChart({ ...q, userIds: 'x' }, TODAY)).toThrow();
    expect(() => parseChart({ ...q, metric: 'accesses' }, TODAY)).toThrow('Mesure inconnue');
  });
});

describe('chart sources', () => {
  const fake = (dimensions: ChartSource['dimensions'], metrics: ChartSource['metrics'] = {}): ChartSource => ({
    label: 'Rendez-vous',
    model: 'Appointment',
    from: Prisma.sql`appointment p`,
    date: Prisma.sql`p.start_at`,
    rows: () => Prisma.sql`TRUE`,
    filter: { dto: AuditFilterDto, sql: auditFilterSql },
    dimensions,
    metrics,
  });

  it('refuses an encrypted column as a dimension or a measure', () => {
    expect(() => checkSource('rdv', fake({ reason: { label: 'Motif', sql: Prisma.sql`p.reason` } }))).toThrow(/encrypted column reason/);
    expect(() => checkSource('rdv', fake({}, { n: { label: 'Motifs', fn: 'distinct', of: Prisma.sql`p."reason"` } }))).toThrow(/encrypted/);
    expect(() => checkSource('rdv', fake({ status: { label: 'Statut', sql: Prisma.sql`p.status::text` } }))).not.toThrow();
  });

  it('refuses an encrypted column of a joined table too (a measurement’s patient)', () => {
    expect(() => checkSource('rdv', fake({ why: { label: 'Motif', sql: Prisma.sql`pa.consultation_reason` } }))).toThrow(/consultation_reason/);
    expect(() => checkSource('rdv', fake({ note: { label: 'Note', sql: Prisma.sql`m.note` } }))).toThrow(/encrypted column note/);
  });

  it('refuses a dimension named like a time step', () => {
    expect(() => checkSource('rdv', fake({ day: { label: 'Jour', sql: Prisma.sql`p.status::text` } }))).toThrow(/time step/);
  });

  it('every registered source passes', () => {
    for (const [id, source] of Object.entries(CHART_SOURCES)) expect(() => checkSource(id, source)).not.toThrow();
  });
});

describe('chart SQL', () => {
  const sqlOf = (query: Record<string, unknown>) =>
    aggregateSql(parse(query), Prisma.sql`TRUE`, { gte: new Date('2026-11-10T23:00:00Z'), lt: new Date('2026-12-10T23:00:00Z') });

  it('keeps every value a parameter: the filter, the period and the time zone', () => {
    const sql = sqlOf({ breakdown: 'ip', userIds: '2c9d4e6f-1a2b-4c3d-8e9f-0a1b2c3d4e5f', ips: '90.2.0.0/24' });
    expect(sql.sql).not.toContain('2c9d4e6f');
    expect(sql.sql).not.toContain('90.2.0.0');
    expect(sql.sql).not.toContain('Europe/Paris');
    expect(sql.values).toEqual(expect.arrayContaining([['2c9d4e6f-1a2b-4c3d-8e9f-0a1b2c3d4e5f'], ['90.2.0.0/24'], 'Europe/Paris', 'YYYY-MM-DD']));
    expect(sql.sql).toContain('GROUPING SETS ((x, xo, b, bo), (x, xo), (b, bo), ())');
  });

  it('ranks dimension values but keeps every time step and ordered value', () => {
    // LIMIT of top_x, then of top_b
    const limits = (q: Record<string, unknown>) => sqlOf(q).values.filter((v) => v === null || v === 20 || v === 8);
    expect(limits({ x: 'ip' })).toEqual([20, 8]);
    expect(limits({ x: 'day' })).toEqual([null, 8]);
    expect(limits({ x: 'hourOfDay' })).toEqual([null, 8]);
  });

  it('counts distinct values for a distinct measure', () => {
    expect(sqlOf({ metric: 'patients' }).sql).toContain('count(DISTINCT v)');
    expect(sqlOf({ metric: 'patients' }).sql).toContain('a.patient_id AS v');
  });
});

describe('chart periods', () => {
  it('reads presets from today, months on calendar bounds', () => {
    expect(resolveRange('month', '2026-03-31')).toEqual({ from: '2026-03-01', to: '2026-03-31' });
    expect(resolveRange('last-month', '2026-03-31')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(resolveRange('last-month', '2026-01-01')).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(resolveRange('30d', '2026-03-01')).toEqual({ from: '2026-01-31', to: '2026-03-01' });
    expect(resolveRange('year', '2026-12-10')).toEqual({ from: '2026-01-01', to: '2026-12-10' });
  });

  it('agrees with the frontend’s copy', () => {
    expect([...RANGE_PRESETS]).toEqual(Object.keys(CHART_RANGE_PRESETS));
    for (const today of ['2026-01-01', '2026-03-31', '2028-02-29', '2026-12-10'])
      for (const range of [...RANGE_PRESETS, '2026-01-01..2026-01-31', '2026-02-29..2026-03-01', 'x'])
        expect(resolveRange(range, today)).toEqual(resolveChartRange(range, today));
  });

  it('lists every step of a time axis', () => {
    expect(timeBuckets('day', '2026-11-30', '2026-12-02')).toEqual(['2026-11-30', '2026-12-01', '2026-12-02']);
    // Weeks keyed by their Monday: 2026-12-02 is a Wednesday
    expect(timeBuckets('week', '2026-12-02', '2026-12-14')).toEqual(['2026-11-30', '2026-12-07', '2026-12-14']);
    expect(timeBuckets('month', '2026-11-15', '2027-02-01')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
    expect(timeBuckets('hour', '2026-12-01', '2026-12-01')).toHaveLength(24);
    expect(timeBuckets('hour', '2026-12-01', '2026-12-01')[13]).toBe('2026-12-01T13');
  });
});
