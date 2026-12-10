import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';

import { AuditFilterDto, auditFilterSql, isIpFilter } from './audit-filter';

const invalid = (query: object) =>
  validateSync(plainToInstance(AuditFilterDto, query), { whitelist: true, forbidNonWhitelisted: true }).map((e) => e.property);

describe('isIpFilter', () => {
  it('takes an address (one host) or a network of any prefix from /8 (IPv4) or /16 (IPv6)', () => {
    for (const ip of ['90.12.4.7', '90.12.4.0/24', '90.12.4.7/32', '10.0.0.0/8', '2a01:cb15::/32', '2a01:cb15::1', '::1/128', '2a01::/16', '::ffff:1.2.3.4'])
      expect(isIpFilter(ip), ip).toBe(true);
  });

  it('refuses a part of an address, a wide or impossible prefix, or anything else', () => {
    for (const ip of ['90.1', '90.12.4', '999.1.1.1', '90.0.0.0/7', '90.12.4.0/33', '2a01::/15', '::1/129', '1.2.3.0/24/8', '1.2.3.0/', '1.2.3.0/2x', 'fe80::1%eth0', "1.2.3.4'; --", '', 42])
      expect(isIpFilter(ip), String(ip)).toBe(false);
  });
});

describe('AuditFilterDto', () => {
  it('takes each criterion once or several times', () => {
    const value = plainToInstance(AuditFilterDto, { ips: '90.12.4.0/24', actions: 'READ' });
    expect(value).toMatchObject({ ips: ['90.12.4.0/24'], actions: ['READ'] });
    expect(invalid({ ips: ['90.12.4.7', '2a01:cb15::/32'], userIds: '6f1c2b0e-1d2a-4c3b-9a8e-123456789abc' })).toEqual([]);
  });

  it('refuses a bad address among good ones, a user that is not an id, an unknown action', () => {
    expect(invalid({ ips: ['90.12.4.7', '90.1'] })).toEqual(['ips']);
    expect(invalid({ ips: '0.0.0.0/0' })).toEqual(['ips']);
    expect(invalid({ userIds: 'Dupont' })).toEqual(['userIds']);
    expect(invalid({ actions: 'STEAL' })).toEqual(['actions']);
    expect(invalid({ patientRef: 'Dupont' })).toEqual(['patientRef']);
  });
});

describe('auditFilterSql', () => {
  it('is TRUE without a filter', () => {
    expect(auditFilterSql({}).sql).toBe('TRUE');
    expect(auditFilterSql({ userIds: [], ips: [] }).sql).toBe('TRUE');
  });

  it('ORs the values of a criterion, ANDs the criteria, every value a parameter', () => {
    const sql = auditFilterSql(
      {
        userIds: ['u1', 'u2'],
        actions: ['READ', 'EXPORT'],
        entities: ['patient'],
        patientRef: '#1A2B',
        ips: ['10.0.0.0/24', '::ffff:1.2.3.4'],
        deviceIds: ['d1'],
      },
      { gte: new Date('2026-12-01T00:00:00Z'), lte: new Date('2026-12-02T00:00:00Z') },
    );
    expect(sql.sql).toBe(
      [
        'a.user_id = ANY(?::text[])',
        'a.action::text = ANY(?::text[])',
        'a.entity = ANY(?::text[])',
        'a.patient_id LIKE ?',
        "(CASE WHEN a.ip_address ILIKE '::ffff:%.%' THEN substr(a.ip_address, 8) ELSE a.ip_address END)::inet <<= ANY(?::inet[])",
        'a.device_id = ANY(?::text[])',
        'a.created_at >= ?',
        'a.created_at <= ?',
      ].join(' AND '),
    );
    expect(sql.values).toEqual([
      ['u1', 'u2'],
      ['READ', 'EXPORT'],
      ['patient'],
      '1a2b%',
      // A mapped IPv4 is looked up as the IPv4 it is
      ['10.0.0.0/24', '1.2.3.4'],
      ['d1'],
      new Date('2026-12-01T00:00:00Z'),
      new Date('2026-12-02T00:00:00Z'),
    ]);
  });
});
