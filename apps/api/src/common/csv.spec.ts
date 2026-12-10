import { describe, expect, it } from 'vitest';

import { toCsv } from './csv';

describe('toCsv', () => {
  it('writes a BOM, « ; » and CRLF, quotes separators and defuses formulas', () => {
    expect(toCsv([['a;b', '=1']])).toBe('\uFEFF"a;b";\'=1\r\n');
  });
});
