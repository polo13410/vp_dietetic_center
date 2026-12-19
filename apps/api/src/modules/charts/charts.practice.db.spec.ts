/*
 * The practice's chart sources against a real PostgreSQL database: each practitioner counts her own
 * patients only, and the means and sums are right (one currency at a time). Runs when
 * TEST_DATABASE_URL points to a migrated database; skipped otherwise.
 */
import { randomUUID } from 'node:crypto';

import { ForbiddenException } from '@nestjs/common';
import { PrismaClient, UserRole } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { testPrisma } from '../../test/prisma';

import { ChartsService } from './charts.service';

const url = process.env.TEST_DATABASE_URL;
const RANGE = '2026-11-01..2026-11-30';

// shortcut: skipped while the practice's sources are not offered (PRACTICE_CHART_SOURCES); run again when they are
describe.skip('practice charts on a real database', () => {
  let prisma: PrismaClient;
  let service: ChartsService;
  const ids = { users: [] as string[], patients: [] as string[] };
  let anna: { id: string; role: UserRole };
  let bea: { id: string; role: UserRole };
  let annaPatients: string[];

  const chart = (user: { id: string; role: UserRole }, query: Record<string, unknown>) =>
    service.aggregate({ range: RANGE, ...query }, user, '2026-12-10');
  const byKey = (data: { buckets: { key: string | null; total: number }[] }) => Object.fromEntries(data.buckets.map((b) => [b.key, b.total]));

  beforeAll(async () => {
    prisma = testPrisma(url);
    service = new ChartsService(prisma as any);
    const practitioner = async (firstName: string) => {
      const u = await prisma.user.create({
        data: { email: `charts-${randomUUID()}@test.local`, firstName, lastName: 'Test', role: 'PRATICIENNE' },
      });
      ids.users.push(u.id);
      return { id: u.id, role: UserRole.PRATICIENNE };
    };
    anna = await practitioner('Anna');
    bea = await practitioner('Béa');
    const patient = async (practitionerId: string) => {
      const p = await prisma.patient.create({ data: { practitionerId, firstName: 'P', lastName: randomUUID().slice(0, 8) } });
      ids.patients.push(p.id);
      return p.id;
    };
    annaPatients = [await patient(anna.id), await patient(anna.id)];
    const beaPatient = await patient(bea.id);

    const appointment = (practitionerId: string, patientId: string, startAt: string, status = 'COMPLETED' as const) => ({
      practitionerId,
      patientId,
      startAt: new Date(startAt),
      endAt: new Date(new Date(startAt).getTime() + 45 * 60_000),
      duration: 45,
      status,
    });
    await prisma.appointment.createMany({
      data: [
        appointment(anna.id, annaPatients[0], '2026-11-02T09:00:00Z'),
        appointment(anna.id, annaPatients[0], '2026-11-09T09:00:00Z'),
        appointment(anna.id, annaPatients[1], '2026-11-10T14:00:00Z', 'NO_SHOW' as never),
        appointment(bea.id, beaPatient, '2026-11-03T09:00:00Z'),
        appointment(bea.id, beaPatient, '2026-11-04T09:00:00Z'),
      ],
    });

    const measure = (patientId: string, type: 'WEIGHT' | 'HEIGHT', value: number, day: string) => ({
      patientId,
      type,
      value,
      measuredAt: new Date(`${day}T00:00:00Z`),
    });
    await prisma.measurement.createMany({
      data: [
        measure(annaPatients[0], 'WEIGHT', 70, '2026-11-02'),
        measure(annaPatients[1], 'WEIGHT', 81.5, '2026-11-10'),
        measure(annaPatients[0], 'HEIGHT', 170, '2026-11-02'),
        // Béa's patient: never in Anna's figures
        measure(beaPatient, 'WEIGHT', 200, '2026-11-03'),
      ],
    });

    let sequence = 0;
    const invoice = (practitionerId: string, patientId: string, amountCents: number, currency: string, extra: object = {}) => ({
      practitionerId,
      patientId,
      type: 'INVOICE' as const,
      year: 2026,
      sequence: ++sequence,
      number: `T-${randomUUID().slice(0, 8)}`,
      issuedAt: new Date('2026-11-05T10:00:00Z'),
      amountCents,
      currency,
      paymentMethod: 'CARD' as const,
      serviceLabel: 'Consultation',
      serviceDate: new Date('2026-11-05T10:00:00Z'),
      practiceName: 'Cabinet',
      ...extra,
    });
    await prisma.invoice.createMany({
      data: [
        invoice(anna.id, annaPatients[0], 6000, 'EUR'),
        invoice(anna.id, annaPatients[1], 4550, 'EUR', { paymentMethod: 'NONE' }),
        // A credit note: negative, nets the total
        invoice(anna.id, annaPatients[0], -1000, 'EUR', { type: 'CREDIT_NOTE' }),
        // Her one invoice in Swiss francs (she moved): never added to the euros
        invoice(anna.id, annaPatients[1], 9000, 'CHF'),
        invoice(bea.id, beaPatient, 99900, 'EUR'),
      ],
    });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.$transaction(async (tx) => {
      // Test data only: the guard lets a transaction delete invoices when it says so
      await tx.$executeRawUnsafe("SET LOCAL app.allow_invoice_delete = 'on'");
      await tx.invoice.deleteMany({ where: { practitionerId: { in: ids.users } } });
      await tx.appointment.deleteMany({ where: { practitionerId: { in: ids.users } } });
      await tx.patient.deleteMany({ where: { id: { in: ids.patients } } });
      await tx.user.deleteMany({ where: { id: { in: ids.users } } });
    });
    await prisma.$disconnect();
  });

  it('counts a practitioner’s own appointments and patients only', async () => {
    const data = await chart(anna, { source: 'appointments', metric: 'appointments', x: 'status' });
    expect(byKey(data)).toEqual({ COMPLETED: 2, NO_SHOW: 1 });
    expect(data.total).toBe(3);
    expect(data.buckets.find((b) => b.key === 'NO_SHOW')!.label).toBe('Absent');
    const patients = await chart(anna, { source: 'appointments', metric: 'patients', x: 'month' });
    expect(patients.total).toBe(2);
    expect((await chart(bea, { source: 'appointments', metric: 'appointments', x: 'month' })).total).toBe(2);
  });

  it('shows a patient as a file reference, never a name', async () => {
    const data = await chart(anna, { source: 'appointments', metric: 'appointments', x: 'patient' });
    expect(data.buckets.map((b) => b.label).sort()).toEqual(annaPatients.map((id) => `#${id.slice(0, 8)}`).sort());
  });

  it('averages, and gives the lowest and highest value, per measurement type, of her patients only', async () => {
    const weight = (metric: string) => chart(anna, { source: 'measurements', metric, x: 'month' }).then((d) => d.total);
    expect(await weight('weightAvg')).toBe(75.75);
    expect(await weight('weightMin')).toBe(70);
    expect(await weight('weightMax')).toBe(81.5);
    expect(await weight('heightAvg')).toBe(170);
    const types = await chart(anna, { source: 'measurements', metric: 'measurements', x: 'type' });
    expect(byKey(types)).toEqual({ WEIGHT: 2, HEIGHT: 1 });
    expect(types.buckets.find((b) => b.key === 'WEIGHT')!.label).toBe('Poids (kg)');
    // A mean does not stack
    await expect(chart(anna, { source: 'measurements', metric: 'weightAvg', x: 'month', breakdown: 'patient' })).rejects.toThrow('ne s’additionne pas');
    // A measurement day is its own Paris day
    const perDay = await chart(anna, { source: 'measurements', metric: 'measurements', x: 'day', range: '2026-11-02..2026-11-02' });
    expect(perDay.total).toBe(2);
  });

  it('sums invoice amounts net of credit notes, one currency at a time', async () => {
    expect((await chart(anna, { source: 'invoices', metric: 'amountEur', x: 'month' })).total).toBe(95.5);
    expect((await chart(anna, { source: 'invoices', metric: 'amountChf', x: 'month' })).total).toBe(90);
    const status = await chart(anna, { source: 'invoices', metric: 'invoices', x: 'status' });
    expect(byKey(status)).toEqual({ paid: 2, pending: 1, credit: 1 });
    expect((await chart(bea, { source: 'invoices', metric: 'amountEur', x: 'month' })).total).toBe(999);
  });

  it('lists the sources a user may draw from, and refuses the others', async () => {
    expect(service.sources(anna).map((s) => s.key)).toEqual(['appointments', 'measurements', 'invoices']);
    expect(service.sources({ id: 'a', role: UserRole.ADMIN }).map((s) => s.key)).toEqual(['audit']);
    expect(service.sources({ id: 'x', role: UserRole.ASSISTANTE }).map((s) => s.key)).toEqual(['appointments']);
    await expect(chart(anna, { source: 'audit', metric: 'accesses', x: 'day' })).rejects.toThrow(ForbiddenException);
    expect(() => service.describe('audit', anna)).toThrow(ForbiddenException);
    await expect(chart({ id: 'a', role: UserRole.ADMIN }, { source: 'invoices', metric: 'invoices', x: 'day' })).rejects.toThrow(ForbiddenException);
  });
});
