import { describe, expect, it } from 'vitest';

import { type AuditFilters, criteriaParams, fromSearch, isIpFilter, toSearch, toggleValue } from './audit-filters';

const USER = '2c9d4e6f-1a2b-4c3d-8e9f-0a1b2c3d4e5f';

describe('audit filters', () => {
  it('round-trips through the URL', () => {
    const filters: AuditFilters = {
      user: { type: 'enum', values: [USER] },
      action: { type: 'enum', values: ['READ', 'EXPORT'] },
      patientId: { type: 'text', value: '1a2b3c4d' },
      ipAddress: { type: 'enum', values: ['90.12.4.0/24', '2a01:cb15::/32'] },
      createdAt: { type: 'date', from: '2026-11-01', to: '2026-11-30' },
      day: { type: 'date', from: '2026-11-12', to: '2026-11-12' },
    };
    const search = toSearch(filters);
    expect(search.toString()).toBe(
      `userIds=${USER}&actions=READ&actions=EXPORT&patientRef=1a2b3c4d&ips=90.12.4.0%2F24&ips=2a01%3Acb15%3A%3A%2F32&from=2026-11-01&to=2026-11-30&day=2026-11-12`,
    );
    expect(fromSearch(search)).toEqual(filters);
  });

  it('never puts a name typed as a file reference, nor an unknown value, in the URL', () => {
    expect(toSearch({ patientId: { type: 'text', value: 'Dupont' } }).toString()).toBe('');
    expect(fromSearch(new URLSearchParams('userIds=u2&actions=HACK&ips=90.1&from=hier'))).toEqual({});
  });

  it('takes an address or a network, with a sensible prefix', () => {
    for (const ok of ['90.12.4.7', '90.12.4.0/24', '10.0.0.0/8', '2a01:cb15::1', '2a01:cb15::/32', '::ffff:1.2.3.4'])
      expect(isIpFilter(ok), ok).toBe(true);
    for (const bad of ['90.1', '90.12.4.0/7', '90.12.4.0/33', '2a01::/8', '2a01:cb15', 'fe80::1%eth0', '1.2.3.4/24/1', ''])
      expect(isIpFilter(bad), bad).toBe(false);
  });

  it('adds a value to its criterion, or takes it out', () => {
    const one = toggleValue(undefined, 'user', USER);
    expect(one).toEqual({ type: 'enum', values: [USER] });
    expect(criteriaParams({ user: toggleValue(one, 'user', USER) })).toEqual({});
    expect(toggleValue({ type: 'text', value: 'abc' }, 'patientId', 'abc')).toBeUndefined();
  });
});
