import { describe, expect, it } from 'vitest';

import { invoiceMailUrl } from './invoice-mail';
import type { InvoiceDto } from './invoices';
import { formatLongDate } from './utils';

const me = { firstName: 'Valérie', lastName: 'Dupont', email: 'valerie@gmail.com' };
const invoice = { type: 'INVOICE' as InvoiceDto['type'], number: '2026-0042', serviceDate: '2026-12-12T09:00:00.000Z' };
const patient = { firstName: 'Martine', email: 'martine.roux@example.com' };

const params = (url: string) => new URL(url).searchParams;

describe('invoiceMailUrl', () => {
  it('opens Gmail compose on her account, ready to send', () => {
    const url = invoiceMailUrl({ invoice, patient, me });
    expect(url.startsWith('https://mail.google.com/mail/?')).toBe(true);
    const p = params(url);
    expect(p.get('view')).toBe('cm');
    expect(p.get('fs')).toBe('1');
    expect(p.get('authuser')).toBe('valerie@gmail.com');
    expect(p.get('to')).toBe('martine.roux@example.com');
    expect(p.get('su')).toBe('Facture n° 2026-0042');
    expect(p.get('body')).toBe(
      `Bonjour Martine,\n\nVeuillez trouver ci-joint la facture de votre séance du ${formatLongDate(invoice.serviceDate)}.\n\nBien cordialement,\nValérie Dupont`,
    );
  });

  it('names a credit note as such', () => {
    const p = params(invoiceMailUrl({ invoice: { ...invoice, type: 'CREDIT_NOTE' as InvoiceDto['type'], number: 'A-2026-0001' }, patient, me }));
    expect(p.get('su')).toBe('Avoir n° A-2026-0001');
    expect(p.get('body')).toContain('l’avoir de votre séance');
  });

  it('leaves the recipient empty when the patient has no e-mail', () => {
    expect(params(invoiceMailUrl({ invoice, patient: { ...patient, email: null }, me })).has('to')).toBe(false);
  });

  it('keeps accents and ampersands intact', () => {
    const p = params(invoiceMailUrl({ invoice, patient: { ...patient, firstName: 'Zoé & Léa' }, me }));
    expect(p.get('body')).toMatch(/^Bonjour Zoé & Léa,/);
  });
});
