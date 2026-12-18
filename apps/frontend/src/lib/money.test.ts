import { describe, expect, it } from 'vitest';

import { formatMoney } from './money';

const plain = (text: string) => text.replace(/\s/g, ' ');

describe('formatMoney', () => {
  it('writes every currency the French way, with a true minus sign', () => {
    expect(plain(formatMoney(4000, 'EUR'))).toBe('40,00 €');
    expect(plain(formatMoney(-5000, 'CHF'))).toBe('−50,00 CHF');
    expect(plain(formatMoney(140030, 'CHF'))).toBe('1 400,30 CHF');
  });
});
