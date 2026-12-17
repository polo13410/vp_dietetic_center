import { ForbiddenException } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';

import { type ChartSource, fixedLabels, NO_FILTER, patientRefs } from '../charts/chart-source';

import { PAYMENT_LABELS } from './invoice-rules';

/** An amount in one currency only: euros and Swiss francs are never added together. */
const amountIn = (currency: 'EUR' | 'CHF') => Prisma.sql`CASE WHEN i.currency = ${currency} THEN i.amount_cents / 100.0 END`;

/**
 * Invoices as a chart source: the practitioner's own (as /invoices: hers only). Amounts are net
 * of credit notes (negative), one measure per currency (FR: €, CH: CHF).
 */
export const invoiceChartSource: ChartSource = {
  label: 'Factures',
  model: 'Invoice',
  from: Prisma.sql`invoice i`,
  date: Prisma.sql`i.issued_at`,
  rows: (user) => {
    if (user.role !== UserRole.PRATICIENNE) throw new ForbiddenException('Les factures sont réservées à la praticienne qui les émet.');
    return Prisma.sql`i.practitioner_id = ${user.id}`;
  },
  filter: NO_FILTER,
  metrics: {
    invoices: { label: 'Factures', fn: 'count' },
    amountEur: { label: 'Montant (€)', fn: 'sum', of: amountIn('EUR') },
    amountChf: { label: 'Montant (CHF)', fn: 'sum', of: amountIn('CHF') },
    patients: { label: 'Patients distincts', fn: 'distinct', of: Prisma.sql`i.patient_id` },
  },
  dimensions: {
    status: {
      label: 'Statut',
      sql: Prisma.sql`CASE WHEN i.type = 'CREDIT_NOTE' THEN 'credit' WHEN i.cancelled_at IS NOT NULL THEN 'cancelled'
        WHEN i.payment_method = 'NONE' AND i.paid_at IS NULL THEN 'pending' ELSE 'paid' END`,
      labels: fixedLabels({ paid: 'Réglée', pending: 'En attente', cancelled: 'Annulée', credit: 'Avoir' }),
    },
    recipient: { label: 'Payeur', sql: Prisma.sql`i.recipient::text`, labels: fixedLabels({ PATIENT: 'Patient', PAYER: 'Organisme' }) },
    payment: { label: 'Mode de règlement', sql: Prisma.sql`i.payment_method::text`, labels: fixedLabels(PAYMENT_LABELS) },
    currency: { label: 'Devise', sql: Prisma.sql`i.currency::text` },
    patient: { label: 'Dossier', sql: Prisma.sql`i.patient_id`, labels: patientRefs },
  },
};
