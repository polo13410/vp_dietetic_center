import { AuditAction, type Prisma } from '@prisma/client';

import { deviceLabel, ipFamily, networkOf } from './device';
import {
  DEVICE_MISMATCH_WINDOW_MS,
  FAILED_2FA_COUNT,
  FAILED_2FA_WINDOW_MS,
  MIN_HISTORY_MS,
  OFF_HOURS_RATIO,
  SIGNAL_LEVEL,
  SIGNAL_TIME_ZONE,
  type SignalLevel,
  type SignalRule,
  TWO_NETWORKS_WINDOW_MS,
  VOLUME_FLOOR,
  VOLUME_PEAK_FACTOR,
} from './signal-rules';

export { SIGNAL_LEVEL, type SignalLevel, type SignalRule } from './signal-rules';

export interface SignalEvent {
  id: string;
  userId: string;
  action: AuditAction;
  entity: string;
  entityId: string | null;
  metadata: Prisma.JsonValue;
  patientId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  deviceId: string | null;
  createdAt: Date;
}

export interface Baseline {
  firstSeen: Date | null;
  devices: Set<string>;
  labels: Set<string>;
  networks: Set<string>;
  hourlyPeak: number;
  /** 168 shares, index = (ISO weekday − 1) × 24 + hour in Europe/Paris: Monday 0 h = 0. */
  hourOfWeekShare: number[];
}

export interface Signal {
  key: string;
  rule: SignalRule;
  level: SignalLevel;
  userId: string;
  /** First triggering event. */
  at: Date;
  /** Journal window to open on click: the hour for volume, the Paris day otherwise. */
  from: Date;
  to: Date;
  value?: number;
  usual?: number;
  detail?: string;
}

const HOUR_MS = 60 * 60 * 1000;

const parisFormat = new Intl.DateTimeFormat('fr-FR', {
  timeZone: SIGNAL_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function parisParts(date: Date) {
  const p = Object.fromEntries(parisFormat.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, hour: +p.hour, minute: +p.minute, day: `${p.year}-${p.month}-${p.day}` };
}

// Paris midnight as an instant. DST switches at 01:00 UTC, so the offset at 00:00 UTC equals the one at Paris midnight.
function parisMidnight(y: number, m: number, d: number): Date {
  const utcMidnight = Date.UTC(y, m - 1, d);
  const p = parisParts(new Date(utcMidnight));
  const offset = Date.UTC(p.y, p.m - 1, p.d, p.hour, p.minute) - utcMidnight;
  return new Date(utcMidnight - offset);
}

export function evaluateSignals(events: SignalEvent[], baselines: Map<string, Baseline>): Signal[] {
  const signals = new Map<string, Signal>();
  const byUser = new Map<string, SignalEvent[]>();
  for (const e of events) {
    const list = byUser.get(e.userId) ?? [];
    byUser.set(e.userId, list);
    list.push(e);
  }

  for (const userId of [...byUser.keys()].sort()) {
    const evs = byUser.get(userId)!.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
    const b = baselines.get(userId);
    const hasHistory = (t: Date) => !!b?.firstSeen && b.firstSeen.getTime() <= t.getTime() - MIN_HISTORY_MS;
    // The first event wins: events are sorted, so `at` is the first trigger and keys stay stable
    const add = (rule: SignalRule, key: string, e: SignalEvent, extra: Partial<Signal> = {}) => {
      if (signals.has(key)) return;
      const p = parisParts(e.createdAt);
      signals.set(key, {
        key,
        rule,
        level: SIGNAL_LEVEL[rule],
        userId,
        at: e.createdAt,
        from: parisMidnight(p.y, p.m, p.d),
        to: parisMidnight(p.y, p.m, p.d + 1),
        ...extra,
      });
    };

    // Wrong codes while setting up the app are a user learning it, not someone guessing
    const enrolling = (e: SignalEvent) => (e.metadata as { enrolling?: boolean } | null)?.enrolling === true;
    const fails = evs.filter((e) => e.action === AuditAction.LOGIN_FAILED && !enrolling(e));
    for (let i = 0; i < fails.length; ) {
      const end = fails[i].createdAt.getTime() + FAILED_2FA_WINDOW_MS;
      let j = i;
      while (j < fails.length && fails[j].createdAt.getTime() < end) j++;
      if (j - i < FAILED_2FA_COUNT) {
        i++;
        continue;
      }
      add('failed_2fa', `failed_2fa:${userId}:${fails[i].createdAt.toISOString()}`, fails[i], { value: j - i });
      i = j; // one signal per burst
    }

    if (b) {
      const threshold = Math.max(VOLUME_PEAK_FACTOR * b.hourlyPeak, VOLUME_FLOOR);
      const hours = new Map<number, { patients: Set<string>; trigger?: SignalEvent }>();
      for (const e of evs) {
        if (!e.patientId || (e.action !== AuditAction.READ && e.action !== AuditAction.EXPORT)) continue;
        const hour = Math.floor(e.createdAt.getTime() / HOUR_MS) * HOUR_MS;
        const h = hours.get(hour) ?? { patients: new Set<string>() };
        hours.set(hour, h);
        h.patients.add(e.patientId);
        if (!h.trigger && h.patients.size > threshold && hasHistory(e.createdAt)) h.trigger = e;
      }
      for (const [hour, h] of hours) {
        if (!h.trigger) continue;
        const key = `volume:${userId}:${new Date(hour).toISOString()}`;
        add('volume', key, h.trigger, { from: new Date(hour), to: new Date(hour + HOUR_MS), value: h.patients.size, usual: b.hourlyPeak });
      }
    }

    // No activity in the baseline period (e.g. back after 97+ days): no profile, so no hour is unusual
    const busiest = b?.hourOfWeekShare.length === 168 ? Math.max(...b.hourOfWeekShare) : 0;
    const labelsByDevice = new Map<string, Map<string, number>>();
    let prev: SignalEvent | undefined;
    for (const e of evs) {
      const t = e.createdAt.getTime();
      const label = deviceLabel(e.userAgent);
      const network = networkOf(e.ipAddress);
      const p = parisParts(e.createdAt);

      if (b && hasHistory(e.createdAt)) {
        // Device ids are recent: with none in the baseline yet, the label decides, or every device would look new
        const knownDevice = e.deviceId && b.devices.size ? b.devices.has(e.deviceId) : b.labels.has(label);
        if (!knownDevice) add('new_device', `new_device:${userId}:${e.deviceId ?? label}`, e, { detail: label });
        else if (network && !b.networks.has(network)) add('new_network', `new_network:${userId}:${network}`, e, { detail: network });

        const weekday = (new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay() + 6) % 7;
        const share = b.hourOfWeekShare[weekday * 24 + p.hour] ?? 0;
        if (busiest > 0 && share < OFF_HOURS_RATIO * busiest) {
          const hh = String(p.hour).padStart(2, '0');
          add('off_hours', `off_hours:${userId}:${p.day}:${hh}`, e, { usual: Math.round(share * 1000) / 10, detail: `${hh} h` });
        }
      }

      // Without a user agent there is no label to compare
      if (e.deviceId && e.userAgent) {
        const seen = labelsByDevice.get(e.deviceId) ?? new Map<string, number>();
        labelsByDevice.set(e.deviceId, seen);
        for (const [other, last] of seen) {
          if (other !== label && t - last < DEVICE_MISMATCH_WINDOW_MS) {
            add('device_mismatch', `device_mismatch:${userId}:${e.deviceId}`, e, { detail: `${other} → ${label}` });
            break;
          }
        }
        seen.set(label, t);
      }

      const prevNetwork = prev && networkOf(prev.ipAddress);
      if (
        prev &&
        prevNetwork &&
        network &&
        prevNetwork !== network &&
        ipFamily(prevNetwork) === ipFamily(network) &&
        t - prev.createdAt.getTime() < TWO_NETWORKS_WINDOW_MS
      ) {
        const pair = [prevNetwork, network].sort().join('|');
        add('two_networks', `two_networks:${userId}:${p.day}:${pair}`, e, { detail: `${prevNetwork} → ${network}` });
      }
      prev = e;

      const isChange = e.action === AuditAction.CREATE || e.action === AuditAction.UPDATE || e.action === AuditAction.DELETE;
      // Her own account (PATCH /me) is not a change to watch
      if (e.entity === 'user' && isChange && e.entityId !== userId) add('account_change', `account_change:${e.id}`, e, { detail: e.action });
    }
  }
  return [...signals.values()];
}
