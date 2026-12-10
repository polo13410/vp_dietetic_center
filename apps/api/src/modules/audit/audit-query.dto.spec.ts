import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';

import { AuditQueryDto, SignalHistoryQueryDto } from './audit-query.dto';

function parse(query: object) {
  const value = plainToInstance(AuditQueryDto, query, { enableImplicitConversion: true });
  const errors = validateSync(value, { whitelist: true, forbidNonWhitelisted: true });
  return { value, invalid: errors.map((e) => e.property) };
}

describe('AuditQueryDto', () => {
  it('accepts a listed column and filters given once or several times', () => {
    const { value, invalid } = parse({ sort: 'action', dir: 'asc', actions: 'READ', entities: ['patient', 'document'], patientRef: '#1a2b', ips: '192.168.1.10' });
    expect(invalid).toEqual([]);
    expect(value.actions).toEqual(['READ']);
  });

  it('refuses any other sort key or direction', () => {
    expect(parse({ sort: 'metadata' }).invalid).toEqual(['sort']);
    expect(parse({ sort: 'userAgent' }).invalid).toEqual(['sort']);
    expect(parse({ dir: 'up' }).invalid).toEqual(['dir']);
  });

  it('refuses filters that are not a reference or an address', () => {
    expect(parse({ patientRef: 'Dupont' }).invalid).toEqual(['patientRef']);
    expect(parse({ ips: ['1.2.3.4', '1.2.3.4; DROP'] }).invalid).toEqual(['ips']);
    expect(parse({ ipContains: '2a01:cb15' }).invalid).toEqual([]);
    expect(parse({ ipContains: "2a01' OR 1=1" }).invalid).toEqual(['ipContains']);
    expect(parse({ actions: ['STEAL'] }).invalid).toEqual(['actions']);
    expect(parse({ userIds: ['not-a-uuid'] }).invalid).toEqual(['userIds']);
  });
});

describe('SignalHistoryQueryDto', () => {
  const invalid = (query: object) => validateSync(plainToInstance(SignalHistoryQueryDto, query)).map((e) => e.property);

  it('takes Paris days only (a full timestamp cannot become a day range)', () => {
    expect(invalid({ from: '2026-12-01', to: '2026-12-10' })).toEqual([]);
    expect(invalid({ from: '2026-12-01T10:00:00Z', to: '2026-12-32' })).toEqual(['from', 'to']);
  });
});
