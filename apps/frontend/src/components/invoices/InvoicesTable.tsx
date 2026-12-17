import type { TableSortKey } from '@vp/types';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';

import { useClientTable } from '../../hooks/useClientTable';
import { formatAmount } from '../../lib/invoice-document';
import {
  countsInTotals,
  downloadInvoicePdf,
  type InvoiceDto,
  invoiceFilename,
  invoiceStatusKey,
  linksText,
  recipientName,
} from '../../lib/invoices';
import { currencySymbol } from '../../lib/money';
import { PAYMENT_METHODS } from '../../lib/patient-file';
import { type ClientColumn, type ColumnFilterDef, valuesFilter } from '../../lib/table';
import { cn, formatLongDate } from '../../lib/utils';
import { ColumnFilter } from '../shared/table/ColumnFilter';
import { FilteredEmptyRow } from '../shared/table/FilteredEmptyRow';
import { SortableHeader } from '../shared/table/SortableHeader';
import { TableFiltersBar } from '../shared/table/TableFiltersBar';
import { Button } from '../ui/button';
import { toast } from '../ui/toaster';

import { InvoicePreviewButton } from './InvoicePreviewButton';
import { InvoiceStatusBadge } from './InvoiceStatusBadge';
import { SendInvoiceButton } from './SendInvoiceButton';

type Column = TableSortKey<'invoices'>;

const STATUSES = [
  { value: 'PAID', label: 'Acquittée' },
  { value: 'UNPAID', label: 'Non réglée' },
  { value: 'CANCELLED', label: 'Annulée' },
  { value: 'CREDIT_NOTE', label: 'Avoir' },
];

/** « Prestation »: a list of the services of the invoices shown (in the table) */
const FILTERS: Record<Exclude<Column, 'service'>, ColumnFilterDef> = {
  number: { type: 'text', placeholder: '2026-0012' },
  issuedAt: { type: 'date' },
  patient: { type: 'text' },
  // a getter: the currency is known once /me is loaded
  amount: {
    type: 'number',
    get unit() {
      return currencySymbol();
    },
  },
  status: { type: 'enum', options: STATUSES },
};

const COLUMNS: Record<Column, ClientColumn<InvoiceDto>> = {
  number: { sortValue: (i) => i.number, filterValue: (i) => [i.number, ...linksText(i)].join(' ') },
  issuedAt: { sortValue: (i) => i.issuedAt },
  patient: { sortValue: (i) => recipientName(i) },
  service: { sortValue: (i) => i.serviceLabel },
  amount: { sortValue: (i) => i.amountCents / 100 },
  status: { sortValue: (i) => STATUSES.find((s) => s.value === invoiceStatusKey(i))?.label, filterValue: invoiceStatusKey },
};

/**
 * Invoices and credit notes, one per row, sorted and filtered by each column. Cancelled invoices
 * and credit notes are struck through with their links (« Annulée par l’avoir n° … »): they are
 * not counted in the totals. On the « Factures » page (with the patient) in the period's order;
 * in a patient's file, latest first.
 */
export function InvoicesTable({ invoices, showPatient = false }: { invoices: InvoiceDto[]; showPatient?: boolean }) {
  const [pending, setPending] = useState<string | null>(null);
  const table = useClientTable(
    showPatient ? 'invoices' : 'patientInvoices',
    showPatient ? { key: 'issuedAt', dir: 'asc' } : { key: 'issuedAt', dir: 'desc' },
    invoices,
    COLUMNS,
  );
  const download = async (invoice: InvoiceDto) => {
    setPending(invoice.id);
    try {
      await downloadInvoicePdf(invoice.id);
    } catch {
      toast({ title: 'Le PDF n’a pas pu être préparé. Réessayez.', variant: 'destructive' });
    } finally {
      setPending(null);
    }
  };

  const filters: Record<Column, ColumnFilterDef> = { ...FILTERS, service: valuesFilter(invoices, (i) => i.serviceLabel) };

  const columns: [Column, string][] = [
    ['number', 'N°'],
    ['issuedAt', 'Date'],
    ...(showPatient ? [['patient', 'Patient'] as [Column, string]] : []),
    ['service', 'Prestation'],
    ['amount', 'Montant'],
    ['status', 'Statut'],
  ];

  return (
    <div className="border-t">
      <TableFiltersBar activeCount={table.activeCount} onReset={table.reset} shown={table.rows.length} />
      <div className="overflow-x-auto">
        <table className="w-full min-w-[44rem] text-base">
          <thead className="bg-muted text-left text-sm text-muted-foreground">
            <tr>
              {columns.map(([key, label]) => (
                <SortableHeader
                  key={key}
                  label={label}
                  sortKey={key}
                  sort={table.sort as { key: Column; dir: 'asc' | 'desc' }}
                  onSort={table.toggle}
                  align={key === 'amount' ? 'right' : 'left'}
                  className={cn(key === 'number' && 'pl-5')}
                  filter={
                    <ColumnFilter
                      label={label}
                      def={filters[key]}
                      value={table.filters[key]}
                      onChange={(value) => table.setFilter(key, value)}
                    />
                  }
                />
              ))}
              {/* Kept in view when the table scrolls sideways on a narrow screen */}
              <th scope="col" className="sticky right-0 w-24 bg-muted pr-3">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {table.rows.length === 0 && (
              <FilteredEmptyRow colSpan={columns.length + 1} onReset={table.reset} />
            )}
            {table.rows.map((invoice) => {
              const counted = countsInTotals(invoice);
              const struck = !counted && 'line-through decoration-1';
              const links = linksText(invoice);
              return (
                <tr key={invoice.id} className={cn('h-14 border-t align-top', !counted && 'text-muted-foreground')}>
                  <td className="min-w-[9rem] py-3 pl-5 pr-3">
                    <span className={cn('whitespace-nowrap font-medium', struck)}>{invoice.number}</span>
                    {links.map((line) => (
                      <span key={line} className="block text-sm">
                        {line}
                      </span>
                    ))}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3">{formatLongDate(invoice.issuedAt, true)}</td>
                  {showPatient && (
                    <td className="whitespace-nowrap px-3 py-3">
                      {invoice.patientId ? (
                        <Link
                          to={`/patients/${invoice.patientId}?onglet=factures`}
                          className="text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {recipientName(invoice)}
                        </Link>
                      ) : (
                        recipientName(invoice)
                      )}
                    </td>
                  )}
                  <td className="px-3 py-3">
                    {invoice.serviceLabel}
                    <span className="block whitespace-nowrap text-sm text-muted-foreground">
                      séance du {formatLongDate(invoice.serviceDate, true)}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 text-right">
                    <span className={cn('tabular-nums', struck)}>{formatAmount(invoice.amountCents, invoice.currency)}</span>
                    <span className="block text-sm text-muted-foreground">{PAYMENT_METHODS[invoice.paymentMethod]}</span>
                    {!!invoice.payerCents && invoice.payerCents > 0 && (
                      <span className="block min-w-[9rem] whitespace-normal text-sm text-muted-foreground">
                        + {formatAmount(invoice.payerCents, invoice.currency)} {invoice.payerName ?? 'organisme'}
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3">
                    <InvoiceStatusBadge invoice={invoice} />
                    {invoice.sentAt && (
                      <span className="block pt-1 text-sm text-muted-foreground">
                        envoyée le {formatLongDate(invoice.sentAt, true)}
                      </span>
                    )}
                  </td>
                  <td className="sticky right-0 bg-card py-1.5 pr-3">
                    <div className="flex justify-end">
                      <InvoicePreviewButton invoice={invoice} />
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={`Télécharger ${invoiceFilename(invoice)}`}
                        title="Télécharger le PDF"
                        onClick={() => download(invoice)}
                        disabled={pending === invoice.id}
                      >
                        <Download aria-hidden />
                      </Button>
                      <SendInvoiceButton invoice={invoice} />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
