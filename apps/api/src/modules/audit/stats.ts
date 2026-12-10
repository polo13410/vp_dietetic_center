import type { AuditAction } from '@prisma/client';

import { dateRange } from '../../common/table/table-query';

import { deviceLabel, networkOf } from './device';
import { SIGNAL_TIME_ZONE } from './signal-rules';

const DAY_MS = 24 * 60 * 60 * 1000;
const TOTALS = ['accesses', 'patients', 'exports', 'logins', 'failedLogins'] as const;

type Count = number | bigint;
type Range = { gte: Date; lte: Date };

/** What the stats queries return (counts come as bigint from raw SQL). */
export interface StatsRows {
  /** One row for the period (current), one for the previous one; a missing row is all zeros */
  totals: ({ current: boolean } & Record<(typeof TOTALS)[number], Count>)[];
  /** Paris day and hour */
  activity: { day: string; hour: number; action: string; n: Count }[];
  users: { userId: string; firstName: string; lastName: string; accesses: Count; patients: Count }[];
  userIps: { userId: string; ip: string; n: Count; lastSeen: Date }[];
  userDevices: { userId: string; deviceId: string | null; userAgent: string | null; n: Count; firstSeen: Date; lastSeen: Date }[];
  /** First appearance of each address, all time */
  ipFirstSeen: { ip: string; firstSeen: Date }[];
  /** Latest LOGIN of each user, all time */
  lastLogins: { userId: string; lastLogin: Date | null }[];
  topPatients: { patientId: string; n: Count; users: Count }[];
}

export type StatsPeriod = { from: string; to: string; previousFrom: string; previousTo: string };

const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * DAY_MS).toISOString().slice(0, 10);

/** Paris midnight starting the day: the offset at 00:00 UTC is the one at Paris midnight (changes happen at 01:00 UTC). */
function parisStart(day: string): Date {
  const offset = new Intl.DateTimeFormat('en', { timeZone: SIGNAL_TIME_ZONE, timeZoneName: 'longOffset' })
    .formatToParts(new Date(`${day}T00:00:00Z`))
    .find((p) => p.type === 'timeZoneName')!
    .value.slice(3);
  return new Date(`${day}T00:00:00${offset || 'Z'}`);
}

/** Inclusive Paris days as instants, like the journal's date filter (start of the first day, end of the last one). */
export const parisDays = (from: string, to: string) =>
  dateRange(parisStart(from).toISOString(), new Date(parisStart(addDays(to, 1)).getTime() - 1).toISOString()) as Range;

/** The period and the previous one of the same number of days, as days and as instants. */
export function statsPeriod(from: string, to: string) {
  const days = Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS) + 1;
  const period = { from, to, previousFrom: addDays(from, -days), previousTo: addDays(from, -1) };
  return { period, current: parisDays(from, to), previous: parisDays(period.previousFrom, period.previousTo) };
}

const iso = (d: Date) => d.toISOString();
const byAccessesDesc = (a: { accesses: number }, b: { accesses: number }) => b.accesses - a.accesses;

export function foldStats(period: StatsPeriod, current: Range, rows: StatsRows) {
  const cur = rows.totals.find((t) => t.current);
  const prev = rows.totals.find((t) => !t.current);
  const totals = Object.fromEntries(
    TOTALS.map((k) => {
      const value = Number(cur?.[k] ?? 0);
      const previous = Number(prev?.[k] ?? 0);
      return [k, { value, previous, delta: previous ? Math.round(((value - previous) / previous) * 100) : null }];
    }),
  ) as Record<(typeof TOTALS)[number], { value: number; previous: number; delta: number | null }>;

  const perDay = new Map<string, Partial<Record<AuditAction, number>>>();
  for (let day = period.from; day <= period.to; day = addDays(day, 1)) perDay.set(day, {});
  const heatmap = Array<number>(168).fill(0);
  for (const r of rows.activity) {
    const counts = perDay.get(r.day)!;
    counts[r.action as AuditAction] = (counts[r.action as AuditAction] ?? 0) + Number(r.n);
    const isoDow = (new Date(`${r.day}T00:00:00Z`).getUTCDay() + 6) % 7;
    heatmap[isoDow * 24 + r.hour] += Number(r.n);
  }

  const names = new Map(rows.users.map((u) => [u.userId, `${u.firstName} ${u.lastName}`]));
  // First sighting of each network, through any of its addresses
  const firstSeen = new Map<string, Date>();
  for (const r of rows.ipFirstSeen) {
    const network = networkOf(r.ip);
    const known = network && firstSeen.get(network);
    if (network && (!known || r.firstSeen < known)) firstSeen.set(network, r.firstSeen);
  }
  const lastLogin = new Map(rows.lastLogins.map((r) => [r.userId, r.lastLogin]));

  const networks = new Map<string, { ips: Set<string>; users: Set<string>; accesses: number; firstSeen: Date; lastSeen: Date }>();
  const userNetworks = new Map<string, Map<string, { ips: Set<string>; accesses: number }>>();
  for (const r of rows.userIps) {
    const network = networkOf(r.ip);
    if (!network) continue;
    const seen = firstSeen.get(network) ?? r.lastSeen;
    const n = networks.get(network) ?? { ips: new Set(), users: new Set(), accesses: 0, firstSeen: seen, lastSeen: r.lastSeen };
    n.ips.add(r.ip);
    n.users.add(r.userId);
    n.accesses += Number(r.n);
    if (seen < n.firstSeen) n.firstSeen = seen;
    if (r.lastSeen > n.lastSeen) n.lastSeen = r.lastSeen;
    networks.set(network, n);
    const mine = userNetworks.get(r.userId) ?? new Map();
    const u = mine.get(network) ?? { ips: new Set(), accesses: 0 };
    u.ips.add(r.ip);
    u.accesses += Number(r.n);
    userNetworks.set(r.userId, mine.set(network, u));
  }

  // Grouped by device id; rows without one by label. The label is the latest one seen.
  const userDevices = new Map<string, Map<string, { id: string | null; label: string; accesses: number; firstSeen: Date; lastSeen: Date }>>();
  for (const r of rows.userDevices) {
    const label = deviceLabel(r.userAgent);
    const key = r.deviceId ?? `label:${label}`;
    const mine = userDevices.get(r.userId) ?? new Map();
    const d = mine.get(key) ?? { id: r.deviceId, label, accesses: 0, firstSeen: r.firstSeen, lastSeen: r.lastSeen };
    d.accesses += Number(r.n);
    if (r.firstSeen < d.firstSeen) d.firstSeen = r.firstSeen;
    if (r.lastSeen >= d.lastSeen) Object.assign(d, { lastSeen: r.lastSeen, label });
    userDevices.set(r.userId, mine.set(key, d));
  }

  return {
    period,
    totals,
    perDay: [...perDay].map(([day, counts]) => ({ day, counts })),
    heatmap,
    users: rows.users
      .map((u) => ({
        id: u.userId,
        name: names.get(u.userId)!,
        accesses: Number(u.accesses),
        patients: Number(u.patients),
        lastLogin: lastLogin.get(u.userId) ? iso(lastLogin.get(u.userId)!) : null,
        networks: [...(userNetworks.get(u.userId) ?? [])]
          .map(([network, n]) => ({ network, ips: [...n.ips].sort(), accesses: n.accesses }))
          .sort(byAccessesDesc),
        devices: [...(userDevices.get(u.userId)?.values() ?? [])]
          .sort((a, b) => b.lastSeen.getTime() - a.lastSeen.getTime())
          .map((d) => ({ ...d, firstSeen: iso(d.firstSeen), lastSeen: iso(d.lastSeen) })),
      }))
      .sort(byAccessesDesc),
    networks: [...networks]
      .map(([network, n]) => ({
        network,
        ips: [...n.ips].sort(),
        users: [...n.users].map((id) => ({ id, name: names.get(id)! })).sort((a, b) => a.name.localeCompare(b.name)),
        accesses: n.accesses,
        firstSeen: iso(n.firstSeen),
        lastSeen: iso(n.lastSeen),
        isNew: n.firstSeen >= current.gte,
      }))
      .sort(byAccessesDesc),
    topPatients: rows.topPatients.map((p) => ({
      ref: `#${p.patientId.slice(0, 8)}`,
      patientId: p.patientId,
      accesses: Number(p.n),
      users: Number(p.users),
    })),
  };
}

export type AuditStats = ReturnType<typeof foldStats>;
