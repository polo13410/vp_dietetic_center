import { type InvoiceDto, invoiceStatus } from '../../lib/invoices';
import { cn } from '../../lib/utils';
import { StatusBadge } from '../shared/StatusBadge';

/** « Acquittée », « Non réglée », « Annulée » or « Avoir », on one line. */
export function InvoiceStatusBadge({ invoice, className }: { invoice: InvoiceDto; className?: string }) {
  const { label, tone } = invoiceStatus(invoice);
  return <StatusBadge status={label} label={label} tone={tone} className={cn('whitespace-nowrap', className)} />;
}
