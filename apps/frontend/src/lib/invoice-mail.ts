/** The mail of an invoice, sent from her Gmail with the PDF attached. */
import { type InvoiceDto, isCreditNote } from './invoices';
import { formatLongDate } from './utils';

/**
 * The subject and a short message, which she reviews before sending. Nothing medical: the number
 * and the date of the séance only.
 */
export function invoiceMail({
  invoice,
  patient,
  me,
}: {
  invoice: Pick<InvoiceDto, 'type' | 'number' | 'serviceDate'>;
  patient: { firstName: string };
  me: { firstName: string; lastName: string };
}): { subject: string; body: string } {
  const credit = isCreditNote(invoice);
  return {
    subject: `${credit ? 'Avoir' : 'Facture'} n° ${invoice.number}`,
    body: `Bonjour ${patient.firstName},\n\nVeuillez trouver ci-joint ${credit ? 'l’avoir' : 'la facture'} de votre séance du ${formatLongDate(invoice.serviceDate)}.\n\nBien cordialement,\n${me.firstName} ${me.lastName}`,
  };
}
