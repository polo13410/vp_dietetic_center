/*
 * Permanent deletion of a patient against a real PostgreSQL database: everything of hers goes
 * (file, sessions, measurements, appointments, documents, tasks, coverages), her issued invoices
 * stay as they were with their links to her and her sessions set to NULL (the invoice guards let
 * exactly that through), and the audit trail keeps its rows.
 * Runs when TEST_DATABASE_URL points to a migrated database (CI does); skipped otherwise.
 */
import { randomUUID } from 'node:crypto';

import { AuditAction, BillingRhythm, PrismaClient, ShareKind, UserRole } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { PatientAccessService } from '../../common/access/patient-access.service';
import { withFieldEncryption } from '../../common/crypto/field-encryption.extension';
import { testPrisma } from '../../test/prisma';
import { InvoicesService } from '../invoices/invoices.service';
import { PayerInvoicesService } from '../invoices/payer-invoices.service';
import { PayersService } from '../invoices/payers.service';
import { ConsultationsService } from '../patient-file/consultations.service';

import { PatientPurgeService } from './patient-purge.service';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('permanent deletion of a patient on a real database', () => {
  let prisma: PrismaClient;
  let invoices: InvoicesService;
  let payerInvoices: PayerInvoicesService;
  let payers: PayersService;
  let sessions: ConsultationsService;
  let purge: PatientPurgeService;
  const storage = { deletePrefix: vi.fn().mockResolvedValue(1), deleteFiles: vi.fn().mockResolvedValue(1) };
  const calendar = { deleteEventSilently: vi.fn().mockResolvedValue(true) };
  const practitioners: string[] = [];
  const NOW = new Date('2026-12-02T10:00:00Z');

  beforeAll(async () => {
    // As in the app: clinical texts are encrypted (the database refuses them in clear)
    prisma = withFieldEncryption(testPrisma(url)) as unknown as PrismaClient;
    const access = new PatientAccessService(prisma as any);
    payerInvoices = new PayerInvoicesService(prisma as any, access);
    invoices = new InvoicesService(prisma as any, access, payerInvoices);
    payers = new PayersService(prisma as any, access);
    sessions = new ConsultationsService(prisma as any, access, invoices);
    purge = new PatientPurgeService(prisma as any, access, storage as any, calendar as any);
    purge.retryDelayMs = 0;
  });

  afterAll(async () => {
    if (!prisma) return;
    const ids = practitioners;
    await prisma.$transaction(async (tx) => {
      // Test data only: the guard lets a transaction delete invoices when it says so
      await tx.$executeRawUnsafe("SET LOCAL app.allow_invoice_delete = 'on'");
      await tx.auditLog.deleteMany({ where: { userId: { in: ids } } });
      await tx.invoiceLine.deleteMany({ where: { invoice: { practitionerId: { in: ids } } } });
      await tx.invoice.deleteMany({ where: { practitionerId: { in: ids } } });
      await tx.task.deleteMany({ where: { createdById: { in: ids } } });
      await tx.document.deleteMany({ where: { uploadedById: { in: ids } } });
      await tx.consultation.deleteMany({ where: { practitionerId: { in: ids } } });
      await tx.appointment.deleteMany({ where: { practitionerId: { in: ids } } });
      await tx.gpReport.deleteMany({ where: { authorId: { in: ids } } });
      await tx.patientCoverage.deleteMany({ where: { patient: { practitionerId: { in: ids } } } });
      await tx.patient.deleteMany({ where: { practitionerId: { in: ids } } });
      await tx.payer.deleteMany({ where: { practitionerId: { in: ids } } });
      await tx.formula.deleteMany({ where: { practitionerId: { in: ids } } });
      await tx.practice.deleteMany({ where: { practitionerId: { in: ids } } });
      await tx.practitionerProfile.deleteMany({ where: { userId: { in: ids } } });
      await tx.user.deleteMany({ where: { id: { in: ids } } });
    });
    await prisma.$disconnect();
  });

  /** A practitioner, a mutuelle, and Martine (archived) with a full file; Paul stays. */
  async function practiceWithFile() {
    const user = await prisma.user.create({
      data: {
        email: `purge-${randomUUID()}@test.local`,
        firstName: 'Valérie',
        lastName: 'Dupont',
        role: UserRole.PRATICIENNE,
        practice: { create: { practiceName: 'Valérie Dupont, diététicienne nutritionniste' } },
        practices: { create: { name: 'Aix', address: '12 rue des Oliviers', zipCode: '13100', city: 'Aix-en-Provence', isDefault: true } },
        formulas: { create: { label: 'Suivi', priceCents: 5000 } },
      },
      include: { formulas: true },
    });
    practitioners.push(user.id);
    const me = { id: user.id, role: user.role };
    const mutuelle = await payers.create(me, { name: 'Mutuelle Horizon', city: 'Marseille', billingRhythm: BillingRhythm.MONTHLY });
    const martine = await prisma.patient.create({
      data: { practitionerId: user.id, firstName: 'Martine', lastName: 'Rôux', email: 'martine@example.fr' },
    });
    const paul = await prisma.patient.create({ data: { practitionerId: user.id, firstName: 'Paul', lastName: 'Roux' } });
    await payers.createCoverage(me, martine.id, { payerId: mutuelle.id, kind: ShareKind.PERCENT, value: 60, coverageNumber: 'PEC-1' });

    const appointment = await prisma.appointment.create({
      data: {
        patientId: martine.id,
        practitionerId: user.id,
        startAt: new Date('2026-11-10T09:00:00Z'),
        endAt: new Date('2026-11-10T10:00:00Z'),
        duration: 60,
        googleEventId: 'evtmartine1',
        googleEventOwnerId: user.id,
      },
    });
    const first = await sessions.create(me, martine.id, { formulaId: user.formulas[0].id, date: '2026-11-10T09:00:00Z' });
    await prisma.consultation.update({ where: { id: first.id }, data: { appointmentId: appointment.id } });
    await sessions.create(me, martine.id, { formulaId: user.formulas[0].id, date: '2026-11-17T09:00:00Z' });
    const patientInvoice = await invoices.issue(me, first.id, NOW);
    const payerInvoice = await payerInvoices.issue(me, mutuelle.id, '2026-11-01', '2026-11-30', NOW);

    await prisma.measurement.create({
      data: { patientId: martine.id, consultationId: first.id, type: 'WEIGHT', value: 72.5, measuredAt: new Date('2026-11-10') },
    });
    await prisma.fileEntry.create({
      data: { patientId: martine.id, field: 'HEALTH', content: 'Hypothyroïdie', date: new Date('2026-11-10') },
    });
    await prisma.lifeEvent.create({ data: { patientId: martine.id, date: new Date('2026-11-12'), title: 'Déménagement' } });
    await prisma.gpReport.create({
      data: { patientId: martine.id, authorId: user.id, date: new Date('2026-11-12'), content: 'Compte rendu' },
    });
    await prisma.consent.create({ data: { patientId: martine.id, type: 'health_data', givenAt: new Date('2026-11-10') } });
    await prisma.document.create({
      data: {
        patientId: martine.id,
        uploadedById: user.id,
        name: 'Bilan',
        originalName: 'bilan.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 13,
        gcsPath: `patients/${martine.id}/a.pdf`,
      },
    });
    await prisma.task.create({ data: { title: 'Rappeler Martine', patientId: martine.id, createdById: user.id } });
    await prisma.task.create({ data: { title: 'Préparer le RDV', appointmentId: appointment.id, createdById: user.id } });
    await prisma.task.create({ data: { title: 'Paul', patientId: paul.id, createdById: user.id } });
    await prisma.auditLog.create({
      data: { userId: user.id, action: AuditAction.READ, entity: 'patient', entityId: martine.id, patientId: martine.id },
    });

    return { me, martine, paul, patientInvoice, payerInvoice };
  }

  it('deletes everything of hers but her issued invoices, which lose their links only', async () => {
    const { me, martine, paul, patientInvoice, payerInvoice } = await practiceWithFile();
    await prisma.patient.update({ where: { id: martine.id }, data: { archivedAt: new Date() } });
    const before = await prisma.invoice.findMany({
      where: { id: { in: [patientInvoice.id, payerInvoice.id] } },
      include: { lines: true },
      orderBy: { number: 'asc' },
    });
    expect(before[0].lines.length + before[1].lines.length).toBeGreaterThan(0);

    await expect(purge.purge(martine.id, 'martine roux', me)).resolves.toEqual({ id: martine.id, cleanupPending: false });

    const where = { patientId: martine.id };
    expect(await prisma.patient.findUnique({ where: { id: martine.id } })).toBeNull();
    const left = await Promise.all([
      prisma.appointment.count({ where }),
      prisma.consultation.count({ where }),
      prisma.measurement.count({ where }),
      prisma.fileEntry.count({ where }),
      prisma.lifeEvent.count({ where }),
      prisma.gpReport.count({ where }),
      prisma.consent.count({ where }),
      prisma.document.count({ where }),
      prisma.patientCoverage.count({ where }),
      prisma.task.count({ where: { createdById: me.id, patientId: null } }),
    ]);
    expect(left).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

    // Her invoices: the same copy, without links to her or her sessions
    const after = await prisma.invoice.findMany({
      where: { id: { in: [patientInvoice.id, payerInvoice.id] } },
      include: { lines: true },
      orderBy: { number: 'asc' },
    });
    expect(after).toHaveLength(2);
    after.forEach((invoice, i) => {
      expect(invoice.patientId).toBeNull();
      expect(invoice.consultationId).toBeNull();
      expect(invoice.lines.every((l) => l.consultationId === null)).toBe(true);
      const strip = ({ patientId: _p, consultationId: _c, lines, ...rest }: any) => ({
        ...rest,
        lines: lines.map(({ consultationId: _, ...line }: any) => line),
      });
      expect(strip(invoice)).toEqual(strip(before[i]));
    });
    expect(after.find((i) => i.id === patientInvoice.id)).toMatchObject({ patientFirstName: 'Martine', patientLastName: 'Rôux' });

    // The audit trail keeps its rows; Paul and his task are untouched
    expect(await prisma.auditLog.count({ where })).toBe(1);
    expect(await prisma.patient.findUnique({ where: { id: paul.id } })).not.toBeNull();
    expect(await prisma.task.count({ where: { patientId: paul.id } })).toBe(1);

    // Then her files and her calendar event
    expect(storage.deletePrefix).toHaveBeenCalledWith(`patients/${martine.id}/`);
    expect(calendar.deleteEventSilently).toHaveBeenCalledWith({ ownerId: me.id, calendarId: null, eventId: 'evtmartine1' });
  });

  it('refuses a patient who is not archived, and leaves her file intact', async () => {
    const { me, martine } = await practiceWithFile();
    await expect(purge.purge(martine.id, 'Martine Rôux', me)).rejects.toThrow('Archivez');
    expect(await prisma.consultation.count({ where: { patientId: martine.id } })).toBe(2);
  });

  it('refuses a wrong name, another practitioner and an assistant', async () => {
    const { me, martine } = await practiceWithFile();
    await prisma.patient.update({ where: { id: martine.id }, data: { archivedAt: new Date() } });
    await expect(purge.purge(martine.id, 'Martine Roussel', me)).rejects.toThrow('ne correspond pas');
    await expect(purge.purge(martine.id, 'Martine Rôux', { id: randomUUID(), role: UserRole.PRATICIENNE })).rejects.toThrow(
      'Accès non autorisé',
    );
    await expect(purge.purge(martine.id, 'Martine Rôux', { id: randomUUID(), role: UserRole.ASSISTANTE })).rejects.toThrow(
      'Accès non autorisé',
    );
    expect(await prisma.patient.findUnique({ where: { id: martine.id } })).not.toBeNull();
  });

  it('still forbids any other change to an issued invoice', async () => {
    const { patientInvoice } = await practiceWithFile();
    await expect(
      prisma.invoice.update({ where: { id: patientInvoice.id }, data: { patientLastName: 'Autre' } }),
    ).rejects.toThrow(/cannot be changed/);
    await expect(prisma.invoice.delete({ where: { id: patientInvoice.id } })).rejects.toThrow(/cannot be deleted/);
  });
});
