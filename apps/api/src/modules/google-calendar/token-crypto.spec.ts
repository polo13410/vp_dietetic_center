import { randomBytes } from 'crypto';

import { describe, expect, it } from 'vitest';

import { decryptToken, encryptToken, parseTokenKey } from './token-crypto';

const key = randomBytes(32);

describe('token encryption', () => {
  it('round-trips a refresh token', () => {
    const token = '1//0gExample-refresh_token.with~characters';
    const stored = encryptToken(token, key);
    expect(stored.startsWith('v1.')).toBe(true);
    expect(stored).not.toContain(token);
    expect(decryptToken(stored, key)).toBe(token);
  });

  it('never gives the same value twice (random IV)', () => {
    expect(encryptToken('same', key)).not.toBe(encryptToken('same', key));
  });

  it('refuses another key', () => {
    const stored = encryptToken('secret', key);
    expect(() => decryptToken(stored, randomBytes(32))).toThrow();
  });

  it('refuses an altered value', () => {
    const [v, iv, tag, ciphertext] = encryptToken('secret', key).split('.');
    const flipped = Buffer.from(ciphertext, 'base64url');
    flipped[0] ^= 1;
    expect(() => decryptToken([v, iv, tag, flipped.toString('base64url')].join('.'), key)).toThrow();
    expect(() => decryptToken('v2.a.b.c', key)).toThrow('Unknown encrypted token format');
    expect(() => decryptToken('not-encrypted', key)).toThrow('Unknown encrypted token format');
  });

  it('parses a 32-byte base64 key and refuses any other length', () => {
    expect(parseTokenKey(key.toString('base64'))).toEqual(key);
    expect(() => parseTokenKey(randomBytes(16).toString('base64'))).toThrow('32 bytes');
    expect(() => parseTokenKey('')).toThrow('32 bytes');
  });
});
