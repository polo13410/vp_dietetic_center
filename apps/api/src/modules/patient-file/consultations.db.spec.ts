/*
 * Moving a session to another day on a real PostgreSQL database: its measurements and medical
 * file versions follow it in the same transaction, its life events and an issued invoice keep
 * their date (the invoice is guarded by the database).
 * Runs when TEST_DATABASE_URL points to a migrated database (CI does); skipped otherwise.
 */
import { randomUUID } from 'node:crypto';

import { PaymentMethod, PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PatientAccessService } from '../../common/access/patient-access.service';
import { withFieldEncryption } from '../../common/crypto/field-encryption.extension';
import { testPrisma } from '../../test/prisma';
import { InvoicesService } from '../invoices/invoices.service';
import { PayerInvoicesService } from '../invoices/payer-invoices.service';

import { ConsultationsService } from './consultations.service';

const url = process.env.TEST_DATABASE_URL;

/** "2026-11-24" of a date-only column. */
const day = (date: Date) => date.toISOString().slice(0, 10);

describe.skipIf(!url)('moving a session on a real database', () => {
  let prisma: PrismaClient;
  let invoices: InvoicesService;
  let sessions: ConsultationsService;
  const practitioners: string[] = [];

  beforeAll(async () => {
    // As in the app: clinical texts are encrypted (the database refuses them in clear)
    prisma = withFieldEncryption(testPrisma(url)) as unknown as PrismaClient;
    const access = new PatientAccessService(prisma as any);
    invoices = new InvoicesService(prisma as any, access, new PayerInvoicesService(prisma as any, access));
    sessions = new ConsultationsService(prisma as any, access, invoices);
  });

  afterAll(async () => {
    if (!prisma) return;
    const ids = practitioners;
    await prisma.$transaction(async (tx) => {
      // Test data only: the guard lets a transaction delete invoices when it says so
      await tx.$executeRawUnsafe("SET LOCAL app.allow_invoice_delete = 'on'");
      await tx.invoice.deleteMany({ where: { practitionerId: { in: ids } } });
      await tx.consultation.deleteMany({ where: { practitionerId: { in: ids } } });
      await tx.patient.deleteMany({ where: { practitionerId: { in: ids } } });
      await tx.practice.deleteMany({ where: { practitionerId: { in: ids } } });
      await tx.practitionerProfile.deleteMany({ where: { userId: { in: ids } } });
      await tx.user.deleteMany({ where: { id: { in: ids } } });
    });
    await prisma.$disconnect();
  });

  /** A session on 20 November with a weight, a file version and a life event written in it. */
  async function sessionWithEntries() {
    const user = await prisma.user.create({
      data: {
        email: `sessions-${randomUUID()}@test.local`,
        firstName: 'Valérie',
        lastName: 'Dupont',
        role: 'PRATICIENNE',
        practice: {
          create: {
            practiceName: 'Valérie Dupont, diététicienne nutritionniste',
            siret: '91234567800011',
            adeli: '139512345',
            vatMention: 'TVA non applicable, article 261-4-1° du CGI',
          },
        },
        practices: {
          create: { name: 'Aix', address: '12 rue des Oliviers', zipCode: '13100', city: 'Aix-en-Provence', isDefault: true },
        },
      },
    });
    practitioners.push(user.id);
    const patient = await prisma.patient.create({
      data: { practitionerId: user.id, firstName: 'Martine', lastName: 'Roux', sex: 'F', dateOfBirth: new Date('1970-01-01') },
    });
    const session = await prisma.consultation.create({
      data: {
        practitionerId: user.id,
        patientId: patient.id,
        date: new Date('2026-11-20T09:00:00Z'),
        formulaLabel: 'Suivi',
        priceCents: 5000,
        paymentMethod: PaymentMethod.CARD,
      },
    });
    const link = { patientId: patient.id, consultationId: session.id };
    await prisma.measurement.create({ data: { ...link, type: 'WEIGHT', value: 78.2, measuredAt: new Date('2026-11-20') } });
    await prisma.measurement.create({
      data: { patientId: patient.id, type: 'HEIGHT', value: 159, measuredAt: new Date('2026-09-01') },
    });
    await prisma.fileEntry.create({ data: { ...link, field: 'HEALTH', content: 'Hypertension', date: new Date('2026-11-20') } });
    await prisma.lifeEvent.create({ data: { ...link, title: 'Déménagement', date: new Date('2026-11-15') } });
    return { user: { id: user.id, role: user.role }, patient, session };
  }

  it('moves its measurements and file versions to the new day, not its life events', async () => {
    const { user, patient, session } = await sessionWithEntries();

    const moved = await sessions.update(user, session.id, { date: '2026-11-24T09:00:00.000Z' });

    expect(moved).toMatchObject({ invoiceKeepsDate: false });
    const measurements = await prisma.measurement.findMany({ where: { patientId: patient.id }, orderBy: { type: 'asc' } });
    expect(measurements.map((m) => [m.type, day(m.measuredAt)])).toEqual([
      ['WEIGHT', '2026-11-24'],
      // Taken on its own: not the session's
      ['HEIGHT', '2026-09-01'],
    ]);
    const [entry] = await prisma.fileEntry.findMany({ where: { consultationId: session.id } });
    expect(day(entry.date)).toBe('2026-11-24');
    const [event] = await prisma.lifeEvent.findMany({ where: { consultationId: session.id } });
    expect(day(event.date)).toBe('2026-11-15');
  });

  it('offers the last weight and height known on its day, from elsewhere than the session', async () => {
    const { user, session } = await sessionWithEntries();
    const opened = await sessions.findOne(user, session.id);
    // Its own weight is not a hint: only the height taken on its own
    expect(opened.lastKnown).toEqual({ HEIGHT: { value: 159, measuredAt: new Date('2026-09-01') } });
  });

  it('keeps the date on the issued invoice and says so', async () => {
    const { user, session } = await sessionWithEntries();
    const invoice = await invoices.issue(user, session.id, new Date('2026-11-20T10:00:00Z'));

    const moved = await sessions.update(user, session.id, { date: '2026-11-24T09:00:00.000Z' });

    expect(moved).toMatchObject({ invoiceKeepsDate: true });
    const kept = await prisma.invoice.findUniqueOrThrow({ where: { id: invoice.id } });
    expect(kept.serviceDate).toEqual(new Date('2026-11-20T09:00:00Z'));
    const [weight] = await prisma.measurement.findMany({ where: { consultationId: session.id } });
    expect(day(weight.measuredAt)).toBe('2026-11-24');
  });
});
