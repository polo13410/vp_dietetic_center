import { describe, expect, it } from 'vitest';

import { invoiceMail } from './invoice-mail';
import type { InvoiceDto } from './invoices';
import { formatLongDate } from './utils';

const me = { firstName: 'Valérie', lastName: 'Dupont' };
const invoice = { type: 'INVOICE' as InvoiceDto['type'], number: '2026-0042', serviceDate: '2026-12-12T09:00:00.000Z' };
const patient = { firstName: 'Martine' };

describe('invoiceMail', () => {
  it('prepares the subject and a short message', () => {
    expect(invoiceMail({ invoice, patient, me })).toEqual({
      subject: 'Facture n° 2026-0042',
      body: `Bonjour Martine,\n\nVeuillez trouver ci-joint la facture de votre séance du ${formatLongDate(invoice.serviceDate)}.\n\nBien cordialement,\nValérie Dupont`,
    });
  });

  it('names a credit note as such', () => {
    const mail = invoiceMail({ invoice: { ...invoice, type: 'CREDIT_NOTE' as InvoiceDto['type'], number: 'A-2026-0001' }, patient, me });
    expect(mail.subject).toBe('Avoir n° A-2026-0001');
    expect(mail.body).toContain('l’avoir de votre séance');
  });
});
