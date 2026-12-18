/** What an invoice or credit note says, from its copies only (it never changes once issued). */
import type { Currency, InvoiceDto } from '@vp/types';

import { currentCurrency, formatMoney } from './money';
import type { PaymentMethod } from './patient-file';

export interface InvoiceDocumentContent {
  title: 'Facture' | 'Avoir';
  number: string;
  /** « 22 novembre 2026 » */
  issuedOn: string;
  /** Name, address, zip code and city, phone */
  practice: string[];
  /** SIRET, RPPS, ADELI */
  identifiers: string[];
  /** « Patient » or « Organisme » (a payer invoice) */
  recipientLabel: 'Patient' | 'Organisme';
  /** Name, address, zip code and city (and the contact of a payer) */
  recipient: string[];
  /** Patient invoices: the session */
  service: { label: string; date: string; amount: string };
  /**
   * Patient invoices with a discount or a payer part (lot 16): the lines between the price and
   * what the patient pays (« Remise », « Net », « dont 30,00 € pris en charge par … »)
   */
  breakdown: { label: string; amount: string }[];
  /** Payer invoices: one line per session, nothing medical */
  lines: { date: string; patient: string; label: string; coverageNumber: string; amount: string }[] | null;
  /** « Total », or « Reste à votre charge » when a payer pays a part */
  totalLabel: string;
  total: string;
  /** « Acquittée — réglée par chèque », « Réglée le 15 décembre 2026 », for a paid invoice only */
  paid: string | null;
  /** « Remplace la facture n° 2026-0012 du 20 novembre 2026 » */
  references: string[];
  /** Typed by the practitioner in « Mon activité »; never invented here */
  vatMention: string | null;
  footer: string | null;
  /** Her signature at issue (PNG data URL), with her name under it */
  signature: { image: string; name: string } | null;
}

/** « réglée en espèces », « réglée par chèque »… */
const PAID_BY: Record<Exclude<PaymentMethod, 'NONE'>, string> = {
  CASH: 'en espèces',
  CHECK: 'par chèque',
  CARD: 'par carte bancaire',
  TRANSFER: 'par virement',
};

const longDate = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Europe/Paris',
});

/** PDF standard fonts have no narrow no-break space: plain spaces instead. */
const plain = (text: string) => text.replace(/[  ]/g, ' ');

export const formatLongDay = (iso: string) => plain(longDate.format(new Date(iso)));

/** « 50,00 € », « −50,00 € », « 50,00 CHF » (on screen; the invoice itself writes « 50.00 CHF ») */
export function formatAmount(cents: number, currency: Currency = currentCurrency()): string {
  return plain(formatMoney(cents, currency));
}

/** « 912 345 678 00011 » (SIREN + NIC) */
function formatSiret(siret: string): string {
  return siret.length === 14 ? `${siret.slice(0, 3)} ${siret.slice(3, 6)} ${siret.slice(6, 9)} ${siret.slice(9)}` : siret;
}

const cityLine = (zipCode: string | null, city: string | null) => [zipCode, city].filter(Boolean).join(' ');
const lines = (...values: (string | null | undefined)[]) => values.filter((v): v is string => !!v && v.trim() !== '');

/** « 1er novembre 2026 » for a day stored at midnight UTC */
function dayText(iso: string): string {
  const [year, month, date] = iso.slice(0, 10).split('-').map(Number);
  // « 1er octobre », as written in French
  return plain(longDate.format(new Date(Date.UTC(year, month - 1, date, 12)))).replace(/^1 /, '1er ');
}

export function invoiceDocumentContent(invoice: InvoiceDto): InvoiceDocumentContent {
  // In the currency it was issued in, whoever prints it, and written as in its country: the screen
  // uses one French format, but a Swiss patient's invoice says « 50.00 CHF »
  const money = (cents: number) =>
    invoice.currency === 'CHF'
      ? plain(new Intl.NumberFormat('fr-CH', { style: 'currency', currency: 'CHF', minimumFractionDigits: 2 }).format(cents / 100))
      : // PDF standard fonts have no « − » (U+2212)
        formatAmount(cents, invoice.currency).replace('−', '-');
  const creditNote = invoice.type === 'CREDIT_NOTE';
  const payerInvoice = invoice.recipient === 'PAYER';
  const references: string[] = [];
  if (payerInvoice && invoice.periodStart && invoice.periodEnd) {
    references.push(`Séances du ${dayText(invoice.periodStart)} au ${dayText(invoice.periodEnd)}`);
  }
  if (payerInvoice && invoice.conventionReference) references.push(`Convention : ${invoice.conventionReference}`);
  if (invoice.cancels) {
    references.push(`Annule la facture n° ${invoice.cancels.number} du ${formatLongDay(invoice.cancels.issuedAt)}`);
  }
  if (invoice.replaces) {
    references.push(`Remplace la facture n° ${invoice.replaces.number} du ${formatLongDay(invoice.replaces.issuedAt)}`);
  }

  const identifiers = lines(
    invoice.siret && `SIRET : ${formatSiret(invoice.siret)}`,
    invoice.rpps && `N° RPPS : ${invoice.rpps}`,
    invoice.adeli && `N° ADELI : ${invoice.adeli}`,
    invoice.gln && `GLN : ${invoice.gln}`,
    invoice.rcc && `N° RCC : ${invoice.rcc}`,
  );

  // A patient invoice shows its price, its discount and the payer part (« dont … pris en charge »)
  const discount = invoice.discountCents ?? 0;
  const payer = invoice.payerCents ?? 0;
  const split = !payerInvoice && !creditNote && invoice.priceCents !== null && (discount > 0 || payer > 0);
  const breakdown: InvoiceDocumentContent['breakdown'] = [];
  if (split) {
    if (discount > 0) {
      breakdown.push({ label: invoice.discountReason ? `Remise (${invoice.discountReason})` : 'Remise', amount: money(-discount) });
      breakdown.push({ label: 'Net', amount: money(invoice.priceCents! - discount) });
    }
    if (payer > 0) {
      breakdown.push({
        label: `dont ${money(payer)} pris en charge par ${invoice.payerName ?? 'un organisme'}`,
        amount: money(-payer),
      });
    }
  }

  let paid: string | null = null;
  if (!creditNote && payerInvoice && invoice.paidAt) paid = `Réglée le ${dayText(invoice.paidAt)}`;
  if (!creditNote && !payerInvoice && invoice.paymentMethod !== 'NONE') {
    paid = `Acquittée — réglée ${PAID_BY[invoice.paymentMethod]}`;
  }

  return {
    title: creditNote ? 'Avoir' : 'Facture',
    number: invoice.number,
    issuedOn: formatLongDay(invoice.issuedAt),
    practice: lines(
      invoice.practiceName,
      invoice.practiceAddress,
      cityLine(invoice.practiceZipCode, invoice.practiceCity),
      invoice.practicePhone && `Tél. : ${invoice.practicePhone}`,
    ),
    identifiers,
    recipientLabel: payerInvoice ? 'Organisme' : 'Patient',
    recipient: payerInvoice
      ? lines(
          invoice.payerName,
          invoice.payerAddress,
          cityLine(invoice.payerZipCode, invoice.payerCity),
          invoice.payerContact && `À l’attention de : ${invoice.payerContact}`,
        )
      : lines(
          [invoice.patientFirstName, invoice.patientLastName].filter(Boolean).join(' '),
          invoice.patientAddress,
          cityLine(invoice.patientZipCode, invoice.patientCity),
        ),
    service: {
      label: invoice.serviceLabel,
      date: `Séance du ${formatLongDay(invoice.serviceDate)}`,
      amount: money(split ? invoice.priceCents! : invoice.amountCents),
    },
    breakdown,
    lines: payerInvoice
      ? (invoice.lines ?? []).map((line) => ({
          date: formatLongDay(line.serviceDate),
          patient: `${line.patientFirstName} ${line.patientLastName}`,
          label: line.serviceLabel,
          coverageNumber: line.coverageNumber ?? '',
          amount: money(line.amountCents),
        }))
      : null,
    totalLabel: split && payer > 0 ? 'Reste à votre charge' : 'Total',
    total: money(invoice.amountCents),
    paid,
    references,
    vatMention: invoice.vatMention?.trim() || null,
    footer: invoice.invoiceFooter?.trim() || null,
    signature: invoice.signatureImage ? { image: invoice.signatureImage, name: invoice.practiceName } : null,
  };
}
