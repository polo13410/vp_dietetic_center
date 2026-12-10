import { AuditAction } from '@prisma/client';
import { describe, expect, it } from 'vitest';

import { type Baseline, evaluateSignals, type SignalEvent, type SignalRule } from './signals';

const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const FIREFOX_LINUX = 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0';
// Tuesday 2026-12-08, 10:00 in Paris (UTC+1)
const T0 = new Date('2026-12-08T09:00:00Z');
const MIN = 60_000;
const at = (minutes: number) => new Date(T0.getTime() + minutes * MIN);

let seq = 0;
function ev(overrides: Partial<SignalEvent> = {}): SignalEvent {
  return {
    id: `e${++seq}`,
    userId: 'u1',
    action: AuditAction.READ,
    entity: 'patient',
    entityId: null,
    metadata: null,
    patientId: null,
    ipAddress: '77.130.249.59',
    userAgent: CHROME_WIN,
    deviceId: 'd1',
    createdAt: T0,
    ...overrides,
  };
}

function baseline(overrides: Partial<Baseline> = {}): Baseline {
  return {
    firstSeen: new Date('2026-09-01T00:00:00Z'),
    devices: new Set(['d1']),
    labels: new Set(['Chrome · Windows']),
    networks: new Set(['77.130.249.0/24']),
    hourlyPeak: 5,
    hourOfWeekShare: Array<number>(168).fill(0.05),
    ...overrides,
  };
}

function run(events: SignalEvent[], b: Baseline | null = baseline(), rule?: SignalRule) {
  const signals = evaluateSignals(events, new Map(b ? [['u1', b]] : []));
  return rule ? signals.filter((s) => s.rule === rule) : signals;
}

describe('evaluateSignals', () => {
  it('failed_2fa: 3 failures within 59 min fire once, spread over 61 min do not', () => {
    const fail = (m: number) => ev({ action: AuditAction.LOGIN_FAILED, entity: 'auth', createdAt: at(m) });
    const signals = run([fail(0), fail(30), fail(59)], null, 'failed_2fa');
    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({
      key: `failed_2fa:u1:${T0.toISOString()}`,
      level: 'high',
      at: T0,
      value: 3,
      from: new Date('2026-12-07T23:00:00Z'),
      to: new Date('2026-12-08T23:00:00Z'),
    });
    expect(run([fail(0), fail(30), fail(61)], null, 'failed_2fa')).toEqual([]);
    expect(run([fail(0), fail(30), fail(60)], null, 'failed_2fa')).toEqual([]);
  });

  it('failed_2fa: wrong codes typed while setting up the app do not count', () => {
    const enrolment = (m: number) => ev({ action: AuditAction.LOGIN_FAILED, entity: 'session', metadata: { enrolling: true }, createdAt: at(m) });
    expect(run([enrolment(0), enrolment(1), enrolment(2)], null, 'failed_2fa')).toEqual([]);
  });

  it('volume: distinct patients in one hour above max(3 × peak, 20)', () => {
    const reads = (n: number) => Array.from({ length: n }, (_, i) => ev({ patientId: `p${i}`, createdAt: at(i) }));
    const signals = run(reads(21), baseline({ hourlyPeak: 5 }), 'volume');
    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({ level: 'high', value: 21, usual: 5, at: at(20), from: T0, to: at(60) });
    expect(run(reads(20), baseline({ hourlyPeak: 5 }), 'volume')).toEqual([]);
    expect(run(reads(30), baseline({ hourlyPeak: 10 }), 'volume')).toEqual([]);
    expect(run(reads(31), baseline({ hourlyPeak: 10 }), 'volume')).toHaveLength(1);
    // the same patient read twice counts once
    expect(run([...reads(20), ev({ patientId: 'p0', createdAt: at(30) })], baseline(), 'volume')).toEqual([]);
  });

  it('new_device: unknown device id, or unknown label without id, once 14 days of history exist', () => {
    const signals = run([ev({ deviceId: 'd2' }), ev({ deviceId: 'd2', createdAt: at(5) })], baseline(), 'new_device');
    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({ level: 'review', detail: 'Chrome · Windows' });
    expect(run([ev({ deviceId: null, userAgent: FIREFOX_LINUX })], baseline(), 'new_device')).toHaveLength(1);
    expect(run([ev({ deviceId: null })], baseline(), 'new_device')).toEqual([]);
    const recent = baseline({ firstSeen: new Date(T0.getTime() - 13 * 24 * 60 * MIN) });
    expect(run([ev({ deviceId: 'd2' })], recent, 'new_device')).toEqual([]);
    const exactly14 = baseline({ firstSeen: new Date(T0.getTime() - 14 * 24 * 60 * MIN) });
    expect(run([ev({ deviceId: 'd2' })], exactly14, 'new_device')).toHaveLength(1);
  });

  it('new_device: without device ids in the baseline yet (rollout), the label decides', () => {
    const rollout = baseline({ devices: new Set() });
    expect(run([ev({ deviceId: 'd2' })], rollout, 'new_device')).toEqual([]);
    expect(run([ev({ deviceId: 'd2', ipAddress: '88.1.2.3' })], rollout, 'new_network')).toMatchObject([{ level: 'info' }]);
    expect(run([ev({ deviceId: 'd2', userAgent: FIREFOX_LINUX })], rollout, 'new_device')).toHaveLength(1);
    expect(run([ev({ deviceId: 'd2' })], null, 'new_device')).toEqual([]);
  });

  it('device_mismatch: one device id with two labels within 24 h', () => {
    const signals = run([ev(), ev({ userAgent: FIREFOX_LINUX, createdAt: at(23 * 60) })], null, 'device_mismatch');
    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({ level: 'review', at: at(23 * 60) });
    expect(run([ev(), ev({ userAgent: FIREFOX_LINUX, createdAt: at(25 * 60) })], null, 'device_mismatch')).toEqual([]);
  });

  it('two_networks: two networks of the same family within 10 min', () => {
    const signals = run([ev(), ev({ ipAddress: '88.1.2.3', createdAt: at(9) })], null, 'two_networks');
    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({ key: 'two_networks:u1:2026-12-08:77.130.249.0/24|88.1.2.0/24', level: 'info' });
    expect(run([ev(), ev({ ipAddress: '88.1.2.3', createdAt: at(11) })], null, 'two_networks')).toEqual([]);
    expect(run([ev(), ev({ ipAddress: '88.1.2.3', createdAt: at(10) })], null, 'two_networks')).toEqual([]);
    expect(run([ev(), ev({ ipAddress: '2a01:cb15:58d:900::1', createdAt: at(2) })], null, 'two_networks')).toEqual([]);
  });

  it('new_network: unknown network from a known device only', () => {
    const known = run([ev({ ipAddress: '88.1.2.3' }), ev({ ipAddress: '88.1.2.4', createdAt: at(30) })]);
    expect(known.filter((s) => s.rule === 'new_network')).toMatchObject([{ level: 'info', detail: '88.1.2.0/24' }]);
    const unknown = run([ev({ ipAddress: '88.1.2.3', deviceId: 'd9' })]);
    expect(unknown.map((s) => s.rule)).toEqual(['new_device']);
    expect(run([ev({ ipAddress: null })], baseline(), 'new_network')).toEqual([]);
  });

  it('off_hours: an hour of the week under 10 % of the user’s busiest hour, once per day and hour', () => {
    const share = Array<number>(168).fill(0.05);
    share[24 + 10] = 0.004; // Tuesday 10 h in Paris, under 0.1 × 5 %
    const signals = run([ev(), ev({ createdAt: at(20) })], baseline({ hourOfWeekShare: share }), 'off_hours');
    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({ key: 'off_hours:u1:2026-12-08:10', level: 'info', at: T0, usual: 0.4 });
    // No activity profile (nothing in the baseline period): no hour is unusual
    expect(run([ev()], baseline({ hourOfWeekShare: Array<number>(168).fill(0) }), 'off_hours')).toEqual([]);
    expect(run([ev()], baseline({ hourOfWeekShare: [] }), 'off_hours')).toEqual([]);
    share[24 + 10] = 0.006;
    expect(run([ev()], baseline({ hourOfWeekShare: share }), 'off_hours')).toEqual([]);
    // Monday 00:30 in Paris is Sunday 23:30 UTC: index 0
    const monday = Array<number>(168).fill(0.05);
    monday[0] = 0;
    expect(run([ev({ createdAt: new Date('2026-12-06T23:30:00Z') })], baseline({ hourOfWeekShare: monday }), 'off_hours')).toHaveLength(1);
  });

  it('off_hours: a uniform 55-hour working week (1.8 % an hour) never fires during its hours, a 3 a.m. access does', () => {
    // Monday to Friday, 8 h to 19 h in Paris: 55 hours of 1/55 each, under the old absolute 2 %
    const week = Array<number>(168).fill(0);
    for (let day = 0; day < 5; day++) for (let hour = 8; hour < 19; hour++) week[day * 24 + hour] = 1 / 55;
    const working = Array.from({ length: 11 }, (_, h) => ev({ createdAt: new Date(Date.UTC(2026, 11, 8, 7 + h, 30)) }));
    expect(run(working, baseline({ hourOfWeekShare: week }), 'off_hours')).toEqual([]);
    const night = run([ev({ createdAt: new Date('2026-12-08T02:00:00Z') })], baseline({ hourOfWeekShare: week }), 'off_hours');
    expect(night).toMatchObject([{ key: 'off_hours:u1:2026-12-08:03', usual: 0 }]);
  });

  it('account_change: a change on a user account', () => {
    const signals = run([ev({ id: 'e42', action: AuditAction.UPDATE, entity: 'user' })], null, 'account_change');
    expect(signals).toMatchObject([{ key: 'account_change:e42', level: 'info' }]);
    expect(run([ev({ action: AuditAction.READ, entity: 'user' })], null, 'account_change')).toEqual([]);
    // Her own account (PATCH /me): not a change by someone else
    expect(run([ev({ action: AuditAction.UPDATE, entity: 'user', entityId: 'u1' })], null, 'account_change')).toEqual([]);
    expect(run([ev({ action: AuditAction.UPDATE, entity: 'user', entityId: 'u2' })], null, 'account_change')).toHaveLength(1);
    // Summer time: the Paris day starts at 22:00 UTC; the 25-hour day of the switch back to winter time
    const summer = run([ev({ action: AuditAction.DELETE, entity: 'user', createdAt: new Date('2026-07-01T21:30:00Z') })], null);
    expect(summer[0]).toMatchObject({ from: new Date('2026-06-30T22:00:00Z'), to: new Date('2026-07-01T22:00:00Z') });
    const fallBack = run([ev({ action: AuditAction.CREATE, entity: 'user', createdAt: new Date('2026-10-25T12:00:00Z') })], null);
    expect(fallBack[0]).toMatchObject({ from: new Date('2026-10-24T22:00:00Z'), to: new Date('2026-10-25T23:00:00Z') });
  });

  it('gives the same keys when evaluated twice', () => {
    const events = [
      ev({ deviceId: 'd2', ipAddress: '88.1.2.3' }),
      ev({ ipAddress: '88.9.9.9', createdAt: at(3) }),
      ev({ action: AuditAction.UPDATE, entity: 'user', createdAt: at(4) }),
    ];
    const keys = (input: SignalEvent[]) => run(input).map((s) => s.key);
    expect(keys(events).length).toBeGreaterThan(0);
    expect(keys([...events].reverse())).toEqual(keys(events));
  });
});
