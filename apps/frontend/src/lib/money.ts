import type { Currency } from '@vp/types';

/**
 * The signed-in practitioner's currency: EUR in France, CHF in Switzerland. Set by AppLayout
 * once /me is loaded; read at render time by the amount formatters and the « € » labels.
 */
let current: Currency = 'EUR';

export const setCurrency = (currency: Currency) => {
  current = currency;
};

export const currentCurrency = (): Currency => current;

/** « € » or « CHF », next to an amount field */
export const currencySymbol = (currency: Currency = current) => (currency === 'CHF' ? 'CHF' : '€');

/** « 40,00 € », « −50,00 CHF »: one French format whatever the currency, with a true minus sign */
export function formatMoney(cents: number, currency: Currency = current, minimumFractionDigits = 2): string {
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency, minimumFractionDigits })
    .format(cents / 100)
    .replace('-', '−');
}

/** What people type around an amount and is not part of it: spaces, « € », « CHF », « fr. » */
export const stripCurrency = (text: string) => text.replace(/\s|€|chf|fr\./gi, '');
