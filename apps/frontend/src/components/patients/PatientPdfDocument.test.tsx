// @vitest-environment node
import { inflateSync } from 'node:zlib';

import { renderToBuffer } from '@react-pdf/renderer';
import type { PatientExportDto } from '@vp/types';
import { describe, expect, it } from 'vitest';

import { PatientPdfDocument } from './PatientPdfDocument';

/** The text drawn on the pages (hex strings of the content streams, WinAnsi encoding). */
function pdfText(pdf: Buffer): string {
  const raw = pdf.toString('latin1');
  let text = '';
  for (const [, stream] of raw.matchAll(/stream\n([\s\S]*?)\nendstream/g)) {
    const content = inflateSync(Buffer.from(stream, 'latin1')).toString('latin1');
    for (const [, array] of content.matchAll(/\[([^\]]*)\] TJ/g)) {
      for (const [, hex] of array.matchAll(/<([0-9a-f]*)>/g)) text += Buffer.from(hex, 'hex').toString('latin1');
    }
  }
  return text.replace(/\x80/g, '€').replace(/\x85/g, '…').replace(/\x92/g, '’').replace(/\x96/g, '–').replace(/\x97/g, '—').replace(/\xa0/g, ' ');
}

const data: PatientExportDto = {
  firstName: 'Martine',
  lastName: 'Roux',
  sex: 'F',
  dateOfBirth: '1971-04-12T00:00:00.000Z',
  birthDateEstimated: false,
  email: 'martine@example.fr',
  phone: '06 12 34 56 78',
  address: '12 rue des Lilas',
  zipCode: '34000',
  city: 'Montpellier',
  familySituation: 'Mariée, 2 enfants',
  profession: 'Enseignante',
  gpName: 'Dr Laurent Garnier',
  consultationReason: 'Perte de poids',
  referralSource: 'Son médecin',
  archivedAt: null,
  createdAt: '2026-09-23T08:00:00.000Z',
  updatedAt: '2026-11-15T08:00:00.000Z',
  practitioner: { firstName: 'Valérie', lastName: 'Dupont', practice: { practiceName: 'Valérie Dupont, diététicienne' } },
  consents: [{ type: 'health_data', version: '1.0', givenAt: '2026-09-23T08:00:00.000Z', revokedAt: null, evidence: null }],
  appointments: [
    { startAt: '2026-09-23T08:00:00.000Z', duration: 60, type: 'IN_PERSON', status: 'COMPLETED', reason: 'Bilan', cancelReason: null },
  ],
  consultations: [
    {
      date: '2026-09-23T08:00:00.000Z',
      formulaLabel: 'Bilan',
      habits: 'Grignotage le soir',
      sessionWork: 'Journal alimentaire',
      advice: 'Petit-déjeuner protéiné',
      priceCents: 6000,
      discountCents: null,
      discountReason: null,
      payerCents: 3000,
      patientCents: 3000,
      paymentMethod: 'CHECK',
      payer: { name: 'Mutuelle Santé Plus' },
      invoiceLines: [{ amountCents: 3000, invoice: { number: '2026-0010', issuedAt: '2026-10-31T10:00:00.000Z', currency: 'EUR' } }],
    },
  ],
  measurements: [{ measuredAt: '2026-09-23T00:00:00.000Z', type: 'WEIGHT', value: 79, note: null }],
  fileEntries: [{ date: '2026-09-23T00:00:00.000Z', field: 'HEALTH', content: 'Hypertension traitée' }],
  lifeEvents: [{ date: '2026-10-01T00:00:00.000Z', category: 'WORK', title: 'Nouveau poste' }],
  gpReports: [{ date: '2026-11-22T00:00:00.000Z', status: 'SENT', sentAt: '2026-11-22T10:00:00.000Z', content: 'Docteur, …' }],
  documents: [{ createdAt: '2026-09-23T09:00:00.000Z', name: 'Bilan sanguin', type: 'ANALYSIS', description: null }],
  tasks: [],
  coverages: [
    {
      payer: { name: 'Mutuelle Santé Plus' },
      kind: 'AMOUNT',
      value: 3000,
      maxSessions: 10,
      startDate: '2026-09-01T00:00:00.000Z',
      endDate: null,
      coverageNumber: 'PC-42',
    },
  ],
  invoices: [
    {
      number: '2026-0006',
      type: 'INVOICE',
      issuedAt: '2026-09-23T10:00:00.000Z',
      serviceLabel: 'Bilan',
      serviceDate: '2026-09-23T08:00:00.000Z',
      amountCents: 3000,
      currency: 'EUR',
      paymentMethod: 'CHECK',
      cancelledAt: null,
    },
  ],
};

describe('PatientPdfDocument', () => {
  it('prints every section of the file, the empty ones said so', async () => {
    const text = pdfText(await renderToBuffer(<PatientPdfDocument data={data} />));
    for (const expected of [
      'Dossier de Martine Roux',
      'Valérie Dupont, diététicienne',
      'Mariée, 2 enfants',
      'Perte de poids',
      'Données de santé',
      'Santé, maladies',
      'Hypertension traitée',
      'Poids',
      'Nouveau poste',
      'Terminé',
      'Grignotage le soir',
      'Petit-déjeuner protéiné',
      'Mutuelle Santé Plus',
      'Facture n° 2026-0010 du 31/10/2026 : 30,00 €',
      'Tarif60,00 €',
      'Docteur, …',
      'PC-42',
      '2026-0006',
      'Bilan sanguin',
      'Analyse',
      'Aucune donnée.',
    ]) {
      expect(text).toContain(expected);
    }
  });
});
