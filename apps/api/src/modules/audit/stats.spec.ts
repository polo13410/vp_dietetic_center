import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';

import { foldStats, type StatsRows, statsPeriod } from './stats';
import { StatsQueryDto } from './stats-query.dto';

const EMPTY: StatsRows = {
  totals: [],
  activity: [],
  users: [],
  userIps: [],
  userDevices: [],
  ipFirstSeen: [],
  lastLogins: [],
  topPatients: [],
};
const at = (iso: string) => new Date(iso);

describe('statsPeriod', () => {
  it('takes Paris days and the same number of days just before', () => {
    const p = statsPeriod('2026-12-01', '2026-12-07');
    expect(p.period).toEqual({ from: '2026-12-01', to: '2026-12-07', previousFrom: '2026-11-24', previousTo: '2026-11-30' });
    // Winter time: Paris midnight is 23:00 UTC the day before
    expect(p.current).toEqual({ gte: at('2026-11-30T23:00:00Z'), lt: at('2026-12-07T23:00:00Z') });
    expect(p.previous).toEqual({ gte: at('2026-11-23T23:00:00Z'), lt: at('2026-11-30T23:00:00Z') });
  });

  it('follows the change to summer time', () => {
    expect(statsPeriod('2026-03-29', '2026-03-29').current).toEqual({
      gte: at('2026-03-28T23:00:00Z'),
      lt: at('2026-03-29T22:00:00Z'),
    });
  });
});

describe('foldStats', () => {
  const { period, current } = statsPeriod('2026-12-07', '2026-12-09');

  it('gives empty lists and zero totals for an empty period', () => {
    const stats = foldStats(period, current, EMPTY);
    expect(stats.totals.accesses).toEqual({ value: 0, previous: 0, delta: null });
    expect(stats.totals.failedLogins).toEqual({ value: 0, previous: 0, delta: null });
    expect(stats.perDay).toEqual([
      { day: '2026-12-07', counts: {} },
      { day: '2026-12-08', counts: {} },
      { day: '2026-12-09', counts: {} },
    ]);
    expect(stats.heatmap).toEqual(Array(168).fill(0));
    expect(stats.users).toEqual([]);
    expect(stats.networks).toEqual([]);
    expect(stats.topPatients).toEqual([]);
  });

  it('compares the totals with the previous period, in whole percents', () => {
    const totals = [
      { current: true, accesses: 15n, patients: 4n, exports: 1n, logins: 3n, failedLogins: 0n },
      { current: false, accesses: 10n, patients: 3n, exports: 0n, logins: 4n, failedLogins: 2n },
    ];
    const t = foldStats(period, current, { ...EMPTY, totals }).totals;
    expect(t.accesses).toEqual({ value: 15, previous: 10, delta: 50 });
    expect(t.patients).toEqual({ value: 4, previous: 3, delta: 33 });
    expect(t.exports).toEqual({ value: 1, previous: 0, delta: null });
    expect(t.logins).toEqual({ value: 3, previous: 4, delta: -25 });
    expect(t.failedLogins).toEqual({ value: 0, previous: 2, delta: -100 });
  });

  it('fills the days without activity and maps hours onto the week', () => {
    const activity = [
      { day: '2026-12-07', hour: 9, action: 'READ', n: 3n }, // Monday 9 h
      { day: '2026-12-07', hour: 9, action: 'LOGIN', n: 1n },
      { day: '2026-12-09', hour: 22, action: 'READ', n: 2n }, // Wednesday 22 h
    ];
    const stats = foldStats(period, current, { ...EMPTY, activity });
    expect(stats.perDay).toEqual([
      { day: '2026-12-07', counts: { READ: 3, LOGIN: 1 } },
      { day: '2026-12-08', counts: {} },
      { day: '2026-12-09', counts: { READ: 2 } },
    ]);
    expect(stats.heatmap[9]).toBe(4);
    expect(stats.heatmap[2 * 24 + 22]).toBe(2);
    expect(stats.heatmap.reduce((a, b) => a + b)).toBe(6);
  });

  it('groups addresses by network and tells a network first seen in the period', () => {
    const rows: StatsRows = {
      ...EMPTY,
      users: [
        { userId: 'u1', firstName: 'Ana', lastName: 'Lys', accesses: 6n, patients: 2n },
        { userId: 'u2', firstName: 'Bea', lastName: 'Roy', accesses: 1n, patients: 0n },
      ],
      userIps: [
        { userId: 'u1', ip: '2a01:cb15:1:2:3:4:5:6', n: 3n, lastSeen: at('2026-12-08T10:00:00Z') },
        { userId: 'u1', ip: '2a01:cb15:1:2::9', n: 2n, lastSeen: at('2026-12-09T10:00:00Z') },
        { userId: 'u1', ip: '10.0.0.1', n: 1n, lastSeen: at('2026-12-07T10:00:00Z') },
        { userId: 'u2', ip: '10.0.0.2', n: 1n, lastSeen: at('2026-12-07T11:00:00Z') },
      ],
      ipFirstSeen: [
        { ip: '2a01:cb15:1:2:3:4:5:6', firstSeen: at('2026-12-08T10:00:00Z') },
        { ip: '2a01:cb15:1:2::9', firstSeen: at('2026-12-09T09:00:00Z') },
        { ip: '10.0.0.1', firstSeen: at('2026-01-01T10:00:00Z') },
        { ip: '10.0.0.2', firstSeen: at('2026-12-07T11:00:00Z') },
      ],
      lastLogins: [{ userId: 'u1', lastLogin: at('2026-12-09T07:00:00Z') }],
    };
    const stats = foldStats(period, current, rows);
    expect(stats.networks).toEqual([
      {
        network: '2a01:cb15:1:2::/64',
        ips: ['2a01:cb15:1:2:3:4:5:6', '2a01:cb15:1:2::9'],
        users: [{ id: 'u1', name: 'Ana Lys' }],
        accesses: 5,
        firstSeen: '2026-12-08T10:00:00.000Z',
        lastSeen: '2026-12-09T10:00:00.000Z',
        isNew: true,
      },
      {
        network: '10.0.0.0/24',
        ips: ['10.0.0.1', '10.0.0.2'],
        users: [
          { id: 'u1', name: 'Ana Lys' },
          { id: 'u2', name: 'Bea Roy' },
        ],
        accesses: 2,
        firstSeen: '2026-01-01T10:00:00.000Z',
        lastSeen: '2026-12-07T11:00:00.000Z',
        isNew: false,
      },
    ]);
    expect(stats.users[0]).toMatchObject({
      id: 'u1',
      name: 'Ana Lys',
      accesses: 6,
      patients: 2,
      lastLogin: '2026-12-09T07:00:00.000Z',
      networks: [
        { network: '2a01:cb15:1:2::/64', ips: ['2a01:cb15:1:2:3:4:5:6', '2a01:cb15:1:2::9'], accesses: 5 },
        { network: '10.0.0.0/24', ips: ['10.0.0.1'], accesses: 1 },
      ],
    });
    expect(stats.users[1]).toMatchObject({ id: 'u2', lastLogin: null });
  });

  it('does not call a network new when another of its addresses was seen before', () => {
    const rows: StatsRows = {
      ...EMPTY,
      users: [{ userId: 'u1', firstName: 'Ana', lastName: 'Lys', accesses: 1n, patients: 0n }],
      // A rotated IPv6 privacy address, first seen today; the same /64 was used months ago through another one
      userIps: [{ userId: 'u1', ip: '2a01:cb15:1:2::9', n: 1n, lastSeen: at('2026-12-08T10:00:00Z') }],
      ipFirstSeen: [
        { ip: '2a01:cb15:1:2::9', firstSeen: at('2026-12-08T10:00:00Z') },
        { ip: '2a01:cb15:1:2::1', firstSeen: at('2026-06-01T10:00:00Z') },
        { ip: '10.9.9.9', firstSeen: at('2025-01-01T10:00:00Z') },
      ],
    };
    expect(foldStats(period, current, rows).networks).toMatchObject([
      { network: '2a01:cb15:1:2::/64', ips: ['2a01:cb15:1:2::9'], firstSeen: '2026-06-01T10:00:00.000Z', isNew: false },
    ]);
  });

  it('groups devices by id, or by label without an id, latest first', () => {
    const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120 Safari/537.36';
    const FIREFOX_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.0) Gecko/20100101 Firefox/120.0';
    const rows: StatsRows = {
      ...EMPTY,
      users: [{ userId: 'u1', firstName: 'Ana', lastName: 'Lys', accesses: 7n, patients: 0n }],
      userDevices: [
        { userId: 'u1', deviceId: 'd1', userAgent: CHROME_WIN, n: 2n, firstSeen: at('2026-12-07T08:00:00Z'), lastSeen: at('2026-12-07T09:00:00Z') },
        { userId: 'u1', deviceId: 'd1', userAgent: FIREFOX_MAC, n: 1n, firstSeen: at('2026-12-08T08:00:00Z'), lastSeen: at('2026-12-08T08:00:00Z') },
        { userId: 'u1', deviceId: null, userAgent: CHROME_WIN, n: 3n, firstSeen: at('2026-12-07T10:00:00Z'), lastSeen: at('2026-12-09T10:00:00Z') },
        { userId: 'u1', deviceId: null, userAgent: `${CHROME_WIN} Extra`, n: 1n, firstSeen: at('2026-12-07T07:00:00Z'), lastSeen: at('2026-12-07T07:00:00Z') },
      ],
    };
    expect(foldStats(period, current, rows).users[0].devices).toEqual([
      { id: null, label: 'Chrome · Windows', accesses: 4, firstSeen: '2026-12-07T07:00:00.000Z', lastSeen: '2026-12-09T10:00:00.000Z' },
      { id: 'd1', label: 'Firefox · macOS', accesses: 3, firstSeen: '2026-12-07T08:00:00.000Z', lastSeen: '2026-12-08T08:00:00.000Z' },
    ]);
  });

  it('sorts users by accesses and gives patients a short reference', () => {
    const rows: StatsRows = {
      ...EMPTY,
      users: [
        { userId: 'u1', firstName: 'Ana', lastName: 'Lys', accesses: 1n, patients: 1n },
        { userId: 'u2', firstName: 'Bea', lastName: 'Roy', accesses: 9n, patients: 1n },
      ],
      topPatients: [{ patientId: '1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d', n: 7n, users: 2n }],
    };
    const stats = foldStats(period, current, rows);
    expect(stats.users.map((u) => u.id)).toEqual(['u2', 'u1']);
    expect(stats.topPatients).toEqual([
      { ref: '#1a2b3c4d', patientId: '1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d', accesses: 7, users: 2 },
    ]);
  });
});

describe('StatsQueryDto', () => {
  const invalid = (query: object) =>
    validateSync(plainToInstance(StatsQueryDto, query), { whitelist: true, forbidNonWhitelisted: true }).flatMap((e) =>
      Object.values(e.constraints ?? {}),
    );

  it('takes the shared filter: users, addresses or networks of any prefix', () => {
    const period = { from: '2026-12-01', to: '2026-12-07' };
    expect(invalid({ ...period, userIds: '6f1c2b0e-1d2a-4c3b-9a8e-123456789abc', ips: ['192.168.1.7', '2a01:cb15::/32'] })).toEqual([]);
    expect(invalid({ ...period, ips: '90.12.0.0/16', actions: 'LOGIN' })).toEqual([]);
    expect(invalid({ ...period, ips: '90.12.0.0/4' })).toEqual(['Adresse IP ou réseau non reconnu (ex. 90.12.4.7 ou 90.12.4.0/24).']);
    expect(invalid({ ...period, userIds: 'nope' })).toEqual(['Utilisateur inconnu.']);
    // The former single-value parameters are gone
    expect(invalid({ ...period, network: '192.168.1.0/24' }).length).toBe(1);
  });

  it('accepts a period of up to 366 days', () => {
    expect(invalid({ from: '2026-12-01', to: '2026-12-01' })).toEqual([]);
    expect(invalid({ from: '2024-01-01', to: '2024-12-31' })).toEqual([]);
  });

  it('refuses an end before the start, a period over 366 days, or anything but a day', () => {
    expect(invalid({ from: '2026-12-02', to: '2026-12-01' })).toEqual(['La fin de la période précède son début.']);
    expect(invalid({ from: '2025-01-01', to: '2026-01-02' })).toEqual(['La période ne peut pas dépasser 366 jours.']);
    expect(invalid({ from: '2026-12-01T00:00:00Z', to: '2026-12-02' }).length).toBeGreaterThan(0);
    expect(invalid({ from: '2026-02-30', to: '2026-03-02' }).length).toBeGreaterThan(0);
    expect(invalid({ to: '2026-12-02' }).length).toBeGreaterThan(0);
  });
});
