import { describe, expect, it } from 'vitest';

import { deviceLabel, ipFamily, networkOf, parseSessionCookie, sessionCookieValue } from './device';

describe('deviceLabel', () => {
  it('names browser and OS', () => {
    expect(deviceLabel('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')).toBe('Chrome · Windows');
    expect(deviceLabel('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1')).toBe('Safari · iPhone');
    expect(deviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0')).toBe('Edge · macOS');
    expect(deviceLabel('Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0')).toBe('Firefox · Linux');
    expect(deviceLabel('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36')).toBe('Chrome · Android');
    expect(deviceLabel(null)).toBe('Inconnu');
    expect(deviceLabel('curl/8.0')).toBe('Autre');
  });
});

describe('networkOf', () => {
  it('keeps the /64 of an IPv6 and the /24 of an IPv4', () => {
    expect(networkOf('2a01:cb15:4fb:bc00:58d2:51f2:310a:12c5')).toBe('2a01:cb15:4fb:bc00::/64');
    expect(networkOf('2a01:cb15:58d:900::1')).toBe('2a01:cb15:58d:900::/64');
    expect(networkOf('77.130.249.59')).toBe('77.130.249.0/24');
    expect(networkOf('::ffff:77.130.249.59')).toBe('77.130.249.0/24');
    expect(networkOf(null)).toBeNull();
    expect(ipFamily('77.130.249.0/24')).toBe(4);
    expect(ipFamily('2a01:cb15:58d:900::/64')).toBe(6);
  });
});

describe('session cookie', () => {
  const DEV = '0b6a1c2e-4f3d-4a5b-9c8d-7e6f5a4b3c2d';
  it('splits on the first dot', () => {
    expect(parseSessionCookie(`${DEV}.abc`)).toEqual({ deviceId: DEV, refreshToken: 'abc' });
    expect(parseSessionCookie('abc')).toEqual({ refreshToken: 'abc' }); // old format, before this change
    expect(parseSessionCookie(`${DEV}.`)).toEqual({ deviceId: DEV }); // after sign-out
    expect(parseSessionCookie(undefined)).toEqual({});
    // Sent by the browser: a device id that is not one of ours is dropped (a new one is issued)
    expect(parseSessionCookie(`${'x'.repeat(65)}.abc`)).toEqual({ refreshToken: 'abc' });
    expect(parseSessionCookie('<script>.abc')).toEqual({ refreshToken: 'abc' });
    expect(parseSessionCookie('dev-1.abc')).toEqual({ refreshToken: 'abc' }); // ours are UUIDs, as the journal filter expects
    expect(parseSessionCookie(`${DEV.toUpperCase()}.abc`)).toEqual({ deviceId: DEV.toUpperCase(), refreshToken: 'abc' });
    expect(sessionCookieValue(DEV, 'abc')).toBe(`${DEV}.abc`);
    expect(sessionCookieValue(DEV)).toBe(`${DEV}.`);
  });
});
