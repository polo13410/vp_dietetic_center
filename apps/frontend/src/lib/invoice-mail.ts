/** The mail of an invoice, prepared in Gmail: she attaches the PDF downloaded at the same time. */
import { type InvoiceDto, isCreditNote } from './invoices';
import { formatLongDate } from './utils';

/**
 * Gmail's compose window on her own account, with the patient's address, the subject and a short
 * text. Nothing medical: the number and the date of the séance only. A Gmail link cannot carry an
 * attachment, hence the PDF downloaded beside it.
 */
export function invoiceMailUrl({
  invoice,
  patient,
  me,
}: {
  invoice: Pick<InvoiceDto, 'type' | 'number' | 'serviceDate'>;
  patient: { firstName: string; email: string | null };
  me: { firstName: string; lastName: string; email: string };
}): string {
  const credit = isCreditNote(invoice);
  const params = new URLSearchParams({ authuser: me.email, view: 'cm', fs: '1' });
  if (patient.email) params.set('to', patient.email);
  params.set('su', `${credit ? 'Avoir' : 'Facture'} n° ${invoice.number}`);
  params.set(
    'body',
    `Bonjour ${patient.firstName},\n\nVeuillez trouver ci-joint ${credit ? 'l’avoir' : 'la facture'} de votre séance du ${formatLongDate(invoice.serviceDate)}.\n\nBien cordialement,\n${me.firstName} ${me.lastName}`,
  );
  return `https://mail.google.com/mail/?${params}`;
}
