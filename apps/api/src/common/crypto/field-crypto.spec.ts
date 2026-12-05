import { randomBytes } from 'crypto';

import { describe, expect, it } from 'vitest';

import { localWrapper } from './data-keys';
import { dataKeyIdOf, decryptField, encryptField, isEncrypted } from './field-crypto';

describe('field encryption', () => {
  const dek = { id: 'dek-1', key: randomBytes(32) };

  it('reads back what it wrote, with a new IV each time', () => {
    const a = encryptField('Hypertension, régime sans sel', dek, 'FileEntry.content');
    const b = encryptField('Hypertension, régime sans sel', dek, 'FileEntry.content');
    expect(isEncrypted(a)).toBe(true);
    expect(a).not.toBe(b);
    expect(dataKeyIdOf(a)).toBe('dek-1');
    expect(decryptField(a, dek.key, 'FileEntry.content')).toBe('Hypertension, régime sans sel');
  });

  it('refuses a value moved to another column, altered, or under another key', () => {
    const stored = encryptField('note', dek, 'Consultation.habits');
    expect(() => decryptField(stored, dek.key, 'Consultation.advice')).toThrow();
    expect(() => decryptField(stored.slice(0, -2) + 'AA', dek.key, 'Consultation.habits')).toThrow();
    expect(() => decryptField(stored, randomBytes(32), 'Consultation.habits')).toThrow();
    expect(() => decryptField('note', dek.key, 'Consultation.habits')).toThrow('Unknown encrypted field format');
  });

  it('wraps a data key with the local key outside production', async () => {
    const key = randomBytes(32);
    expect((await localWrapper.unwrap(await localWrapper.wrap(key))).equals(key)).toBe(true);
  });
});
