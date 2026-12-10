import { isIP } from 'node:net';

export function deviceLabel(userAgent: string | null | undefined): string {
  if (!userAgent) return 'Inconnu';
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /Firefox\//.test(userAgent)
      ? 'Firefox'
      : /Chrome\//.test(userAgent)
        ? 'Chrome'
        : /Safari\//.test(userAgent)
          ? 'Safari'
          : null;
  if (!browser) return 'Autre';
  const os = /iPhone/.test(userAgent)
    ? 'iPhone'
    : /iPad/.test(userAgent)
      ? 'iPad'
      : /Android/.test(userAgent)
        ? 'Android'
        : /Windows/.test(userAgent)
          ? 'Windows'
          : /Mac OS X|Macintosh/.test(userAgent)
            ? 'macOS'
            : /Linux/.test(userAgent)
              ? 'Linux'
              : null;
  return os ? `${browser} · ${os}` : browser;
}

/** /24 for IPv4 (also when IPv4-mapped), /64 for IPv6; null when there is no valid address. */
export function networkOf(ip: string | null | undefined): string | null {
  if (!ip) return null;
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1] ?? ip;
  const family = isIP(v4);
  if (family === 4) return `${v4.split('.').slice(0, 3).join('.')}.0/24`;
  if (family !== 6) return null;
  const [head, tail] = v4.split('::');
  const headGroups = head ? head.split(':') : [];
  const tailGroups = tail ? tail.split(':') : [];
  const groups =
    tail === undefined ? headGroups : [...headGroups, ...Array(8 - headGroups.length - tailGroups.length).fill('0'), ...tailGroups];
  return `${groups.slice(0, 4).map((g) => parseInt(g, 16).toString(16)).join(':')}::/64`;
}

export function ipFamily(network: string): 4 | 6 {
  return network.includes(':') ? 6 : 4;
}

// Firebase Hosting (in front of the app) only guarantees to forward a cookie with this name
export const SESSION_COOKIE = '__session';

// The refresh token is hex and the device id a UUID: neither contains '.', so the first '.' splits unambiguously.
export function parseSessionCookie(value: string | undefined): { deviceId?: string; refreshToken?: string } {
  if (!value) return {};
  const dot = value.indexOf('.');
  if (dot === -1) return { refreshToken: value };
  const deviceId = value.slice(0, dot);
  const refreshToken = value.slice(dot + 1);
  // Sent by the browser: only a UUID (ours come from randomUUID; the journal filter takes UUIDs) reaches the tokens and the trail
  const valid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(deviceId);
  return { ...(valid && { deviceId }), ...(refreshToken && { refreshToken }) };
}

export function sessionCookieValue(deviceId: string, refreshToken?: string): string {
  return `${deviceId}.${refreshToken ?? ''}`;
}
