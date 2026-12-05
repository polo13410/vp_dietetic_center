import { describe, expect, it } from 'vitest';

import {
  digitsOnly,
  isValidAdeli,
  isValidGln,
  isValidRcc,
  isValidRpps,
  isValidSiret,
  passesLuhn,
  rccOnly,
} from './identifiers';

describe('identifiers', () => {
  it('computes the Luhn checksum', () => {
    expect(passesLuhn('79927398713')).toBe(true);
    expect(passesLuhn('79927398710')).toBe(false);
  });

  it('accepts a SIRET of 14 digits with the right checksum', () => {
    expect(isValidSiret('91234567800011')).toBe(true);
  });

  it('refuses a SIRET with a wrong checksum, a wrong length or letters', () => {
    expect(isValidSiret('91234567800012')).toBe(false);
    expect(isValidSiret('9123456780001')).toBe(false);
    expect(isValidSiret('912345678000110')).toBe(false);
    expect(isValidSiret('9123456780001A')).toBe(false);
  });

  it('accepts an ADELI of 9 digits and an RPPS of 11 digits, nothing else', () => {
    expect(isValidAdeli('139512345')).toBe(true);
    expect(isValidAdeli('10101234567')).toBe(false);
    expect(isValidAdeli('13951234')).toBe(false);
    expect(isValidAdeli('13951234A')).toBe(false);
    expect(isValidRpps('10101234567')).toBe(true);
    expect(isValidRpps('139512345')).toBe(false);
    expect(isValidRpps('1010123456A')).toBe(false);
  });

  it('removes the spaces, dots and dashes used to group digits', () => {
    expect(digitsOnly('912 345 678 00011')).toBe('91234567800011');
    expect(digitsOnly('13-95.12 345')).toBe('139512345');
    expect(digitsOnly(null)).toBe(null);
  });
});

describe('Swiss identifiers', () => {
  it('accepts a GLN of 13 digits with the right GS1 check digit', () => {
    expect(isValidGln('7601000000002')).toBe(true);
    expect(isValidGln('7601003000016')).toBe(true);
  });

  it('refuses a GLN with a wrong check digit, a wrong length or letters', () => {
    expect(isValidGln('7601000000003')).toBe(false);
    expect(isValidGln('760100000000')).toBe(false);
    expect(isValidGln('760100000000A')).toBe(false);
  });

  it('accepts an RCC as a letter and 6 digits, once typed spaces and dots are removed', () => {
    expect(isValidRcc(rccOnly('h 1234.56') as string)).toBe(true);
    expect(isValidRcc('H12345')).toBe(false);
    expect(isValidRcc('1234567')).toBe(false);
  });
});
