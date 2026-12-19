/*
 * Local demo data: three accounts, the practitioner's activity (printed on invoices), her two
 * practices (Aix-en-Provence, the default one, and Marseille, with its own SIRET), two formulas
 * that are also her types of appointment (Bilan 60 €, 1 h; Suivi 50 €, 45 min), and seven
 * patients with
 * realistic follow-ups (sessions, weights, medical file with its history, life events).
 * Martine Roux is the test case of docs/REFONTE.md § 3.1: woman, 56, 1.59 m, 79 → 78.2 →
 * 76.5 kg (BMI 31.25, BMR 5.86 / 5.83 / 5.77 MJ, 1 400.3 / 1 393.5 / 1 378.9 kcal), with her
 * weight history before the follow-up. Hugo Lefèvre is a 10-year-old boy whose heights from his
 * health booklet follow his growth (BMI on the IOTF curves, § 3.1).
 * Past sessions are invoiced through the app's own rules, except the two latest (« à facturer »);
 * one invoice was corrected (credit note + new invoice). Martine has a report to her GP sent after
 * the bilan, and a draft pre-filled today by the app.
 * Lot 16: the Mutuelle Horizon Santé covers Martine (60 % of each session, 10 sessions) and Marie
 * (20 € per session); its invoice of the month of Martine's bilan is issued, the next month is
 * to bill. Thomas has a student discount, Marie a discount on her last session, Claire one
 * session offered.
 * Dates are relative to today, so the dashboard always has something to show.
 * Re-running the seed rebuilds the demo patients from scratch.
 *
 * Staging (review with the practitioner): SEED_PRACTITIONER_EMAIL=<her Google address> puts the
 * demo data on that existing, active practitioner account instead of creating the demo accounts.
 * Never on a production database: the seed refuses a database whose name contains « prod ».
 */
import { PrismaPg } from '@prisma/adapter-pg';
import {
  AppointmentStatus,
  AppointmentType,
  FileField,
  GpReportStatus,
  LifeEventCategory,
  MetricType,
  PaymentMethod,
  PrismaClient,
  Sex,
  ShareKind,
  TaskPriority,
  TaskStatus,
  UserRole,
} from '@prisma/client';

import { PatientAccessService } from '../src/common/access/patient-access.service';
import { withFieldEncryption } from '../src/common/crypto/field-encryption.extension';
import { parisDay } from '../src/common/paris-time';
import { InvoicesService } from '../src/modules/invoices/invoices.service';
import { PayerInvoicesService } from '../src/modules/invoices/payer-invoices.service';
import { firstOfMonth, lastOfMonth } from '../src/modules/invoices/payer-periods';
import { PayersService } from '../src/modules/invoices/payers.service';
import { splitColumns } from '../src/modules/invoices/session-split';
import { GpReportsService } from '../src/modules/patient-file/gp-reports.service';

// A data key made with the development key would be unreadable by the staging API
if (process.env.SEED_PRACTITIONER_EMAIL && !process.env.KMS_KEY_NAME) {
  throw new Error('Seeding staging needs KMS_KEY_NAME (the environment’s Cloud KMS key)');
}
const prisma = withFieldEncryption(
  new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) }),
);

const DAY = 24 * 3600 * 1000;
const today = new Date();
today.setHours(0, 0, 0, 0);
/** A date `days` from today (negative = past), at the given hour. */
const at = (days: number, hour = 10, minute = 0) => {
  const d = new Date(today.getTime() + days * DAY);
  d.setHours(hour, minute, 0, 0);
  return d;
};
/** The calendar day of a date, for date-only columns. */
const dayOf = (d: Date) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
/** Born `years` ago, the birthday having been `daysAgo` days ago (so the age is stable for a while). */
const bornYearsAgo = (years: number, daysAgo: number) => {
  const d = new Date(today.getTime() - daysAgo * DAY);
  return dayOf(new Date(d.getFullYear() - years, d.getMonth(), d.getDate()));
};
/** January 1st of the estimated birth year, when only the age is known (§ 3.1). */
const estimatedBirth = (age: number) => new Date(Date.UTC(today.getFullYear() - age, 0, 1));

// Fixed ids so the seed can be re-run
const PATIENT_IDS = {
  martine: '0b6f3d4e-1c55-4a7e-9d1a-000000000006',
  marie: '0b6f3d4e-1c55-4a7e-9d1a-000000000001',
  thomas: '0b6f3d4e-1c55-4a7e-9d1a-000000000002',
  claire: '0b6f3d4e-1c55-4a7e-9d1a-000000000003',
  emma: '0b6f3d4e-1c55-4a7e-9d1a-000000000004',
  lucas: '0b6f3d4e-1c55-4a7e-9d1a-000000000005',
  hugo: '0b6f3d4e-1c55-4a7e-9d1a-000000000007',
};

type Formulas = { bilan: string; suivi: string };
type Practices = { aix: string; marseille: string };

type SessionSeed = {
  daysAgo: number;
  paymentMethod: PaymentMethod;
  weight?: number;
  /** Other measurements (height, waist…) */
  measurements?: Partial<Record<MetricType, number>>;
  habits?: string;
  sessionWork: string;
  advice: string;
  /** Medical file sections written or updated during the session */
  file?: Partial<Record<FileField, string>>;
  events?: { daysAgo: number; title: string; category?: LifeEventCategory }[];
};

/** No password: accounts sign in with Google, or locally with the dev sign-in (DEV_LOGIN=true). */
async function upsertUser(
  email: string,
  data: { firstName: string; lastName: string; role: UserRole; phone?: string },
) {
  return prisma.user.upsert({
    where: { email },
    update: {},
    create: { email, isActive: true, ...data },
  });
}

/** The practitioner's formulas (managed in the settings, lot 3), with their duration (lot 15). */
async function upsertFormulas(practitionerId: string): Promise<Formulas> {
  const upsert = async (label: string, priceCents: number, durationMinutes: number, position: number) => {
    const existing = await prisma.formula.findFirst({ where: { practitionerId, label } });
    if (existing) return existing.id;
    return (
      await prisma.formula.create({ data: { practitionerId, label, firstAppointment: label === 'Bilan', priceCents, durationMinutes, position } })
    ).id;
  };
  return { bilan: await upsert('Bilan', 6000, 60, 0), suivi: await upsert('Suivi', 5000, 45, 1) };
}

const DURATION = { bilan: 60, suivi: 45 };

/**
 * Where she consults: Aix-en-Provence (her default practice) and, two days a week, Marseille,
 * a secondary establishment with its own SIRET (fictitious numbers that pass the checks).
 */
async function upsertPractices(practitionerId: string): Promise<Practices> {
  const upsert = async (data: { name: string; address: string; zipCode: string; city: string; phone?: string; siret?: string; isDefault?: boolean }) => {
    // The default one may already exist under another name (created by the lot 15 migration)
    const existing = await prisma.practice.findFirst({
      where: { practitionerId, OR: [{ name: data.name }, ...(data.isDefault ? [{ isDefault: true }] : [])] },
    });
    if (existing) return (await prisma.practice.update({ where: { id: existing.id }, data })).id;
    return (await prisma.practice.create({ data: { practitionerId, ...data } })).id;
  };
  return {
    aix: await upsert({
      name: 'Cabinet d’Aix',
      address: '12 rue des Oliviers',
      zipCode: '13100',
      city: 'Aix-en-Provence',
      phone: '04 42 12 34 56',
      isDefault: true,
    }),
    marseille: await upsert({
      name: 'Maison de santé Castellane',
      address: '40 rue de Rome',
      zipCode: '13006',
      city: 'Marseille',
      siret: '91234567800029',
    }),
  };
}

/** Her activity, as printed on her invoices (fictitious numbers that pass the checks). */
async function upsertActivity(userId: string) {
  const practice = {
    practiceName: 'Valérie Dupont, diététicienne nutritionniste',
    siret: '91234567800011',
    adeli: '139512345',
    vatMention: 'TVA non applicable, article 261-4-1° du CGI',
    invoiceFooter: 'Règlement à réception. Merci de votre confiance.',
  };
  await prisma.practitionerProfile.upsert({
    where: { userId },
    update: {},
    create: { userId, ...practice },
  });
}

/** Removes the demo patients, the practitioner's payers, and everything attached to them. */
async function resetDemoPatients(practitionerId: string) {
  const patientId = { in: Object.values(PATIENT_IDS) };
  const ofPayers = { recipient: 'PAYER' as const, practitionerId };
  await prisma.$transaction(async (tx) => {
    // Demo invoices only: issued invoices are otherwise never deleted (database guard)
    await tx.$executeRawUnsafe("SET LOCAL app.allow_invoice_delete = 'on'");
    await tx.invoiceLine.deleteMany({ where: { invoice: { OR: [{ patientId }, ofPayers] } } });
    await tx.invoice.updateMany({ where: ofPayers, data: { creditNoteId: null, replacedById: null } });
    await tx.invoice.deleteMany({ where: ofPayers });
    await tx.invoice.deleteMany({ where: { patientId } });
    await tx.patientCoverage.deleteMany({ where: { patientId } });
    await tx.payer.deleteMany({ where: { practitionerId } });
    await tx.gpReport.deleteMany({ where: { patientId } });
    await tx.fileEntry.deleteMany({ where: { patientId } });
    await tx.measurement.deleteMany({ where: { patientId } });
    await tx.lifeEvent.deleteMany({ where: { patientId } });
    await tx.consultation.deleteMany({ where: { patientId } });
    await tx.task.deleteMany({ where: { patientId } });
    await tx.document.deleteMany({ where: { patientId } });
    await tx.appointment.deleteMany({ where: { patientId } });
    await tx.consent.deleteMany({ where: { patientId } });
    await tx.patient.deleteMany({ where: { id: patientId } });
  });
}

/**
 * Invoices of the past sessions, issued with the app's own rules (numbering, copies, credit
 * notes) one hour after each session. The two latest sessions are left « à facturer ».
 * Martine's « Suivi 1 » was invoiced « Non réglé », the cheque was noted afterwards: its invoice
 * is corrected today (credit note + new invoice).
 */
async function seedInvoices(practitionerId: string, payerInvoice: PayerInvoiceSeed) {
  const user = { id: practitionerId, role: UserRole.PRATICIENNE };
  const access = new PatientAccessService(prisma as any);
  const payerInvoices = new PayerInvoicesService(prisma as any, access);
  const invoices = new InvoicesService(prisma as any, access, payerInvoices);
  const sessions = await prisma.consultation.findMany({
    where: { practitionerId, patientId: { in: Object.values(PATIENT_IDS) } },
    orderBy: { date: 'asc' },
  });
  const corrected = sessions.filter((s) => s.patientId === PATIENT_IDS.martine)[1];
  let toCorrect: string | null = null;
  let payerIssued = false;
  // In the order they were issued: numbers follow the dates, patients and payers in one series
  const issuePayerInvoice = () =>
    payerInvoices.issue(user, payerInvoice.payerId, payerInvoice.from, payerInvoice.to, payerInvoice.issuedAt);
  for (const s of sessions.slice(0, -2)) {
    const issuedAt = new Date(s.date.getTime() + 3600 * 1000);
    if (!payerIssued && issuedAt > payerInvoice.issuedAt) {
      await issuePayerInvoice();
      payerIssued = true;
    }
    // A session offered, or paid in full by the payer, has no patient invoice
    if (s.patientCents === 0) continue;
    if (s.id !== corrected.id) {
      await invoices.issue(user, s.id, issuedAt);
      continue;
    }
    await prisma.consultation.update({ where: { id: s.id }, data: { paymentMethod: PaymentMethod.NONE } });
    toCorrect = (await invoices.issue(user, s.id, issuedAt)).id;
    await prisma.consultation.update({ where: { id: s.id }, data: { paymentMethod: PaymentMethod.CHECK } });
  }
  if (!payerIssued) await issuePayerInvoice();
  if (toCorrect) await invoices.correct(user, toCorrect, at(0, 9));
}

interface PayerInvoiceSeed {
  payerId: string;
  from: string;
  to: string;
  issuedAt: Date;
}

/**
 * Lot 16: two payers (a mutuelle billed monthly, an association on demand); the mutuelle covers
 * Martine (60 % of each session, 10 sessions, from her bilan) and Marie (20 € per session from
 * the same day). Thomas has a 20 % student discount, Marie 10 € off her last session, Claire her
 * third session offered. Then each
 * session's split is computed, as the app does. Returns the mutuelle's invoice to issue: the
 * month of Martine's bilan, billed on the 1st of the next month.
 */
async function seedPayers(practitionerId: string): Promise<PayerInvoiceSeed> {
  const user = { id: practitionerId, role: UserRole.PRATICIENNE };
  const payers = new PayersService(prisma as any, new PatientAccessService(prisma as any));
  const mutuelle = await payers.create(user, {
    name: 'Mutuelle Horizon Santé',
    address: '8 boulevard de la Liberté',
    zipCode: '13001',
    city: 'Marseille',
    contact: 'Service prestations, prestations@horizon-sante.example',
    conventionReference: 'CONV-2026-114',
  });
  await payers.create(user, {
    name: 'Association Sport Santé Provence',
    city: 'Aix-en-Provence',
    billingRhythm: 'ON_DEMAND',
    notes: 'Prend en charge le bilan des adhérents sur présentation de la carte.',
  });
  const bilanDay = parisDay(at(-60));
  await prisma.patientCoverage.create({
    data: {
      patientId: PATIENT_IDS.martine,
      payerId: mutuelle.id,
      kind: ShareKind.PERCENT,
      value: 60,
      maxSessions: 10,
      startDate: new Date(`${bilanDay}T00:00:00Z`),
      coverageNumber: 'PEC-0042',
    },
  });
  await prisma.patientCoverage.create({
    data: {
      patientId: PATIENT_IDS.marie,
      payerId: mutuelle.id,
      kind: ShareKind.AMOUNT,
      value: 2000,
      startDate: new Date(`${bilanDay}T00:00:00Z`),
      coverageNumber: 'PEC-0057',
    },
  });

  const sessions = await prisma.consultation.findMany({
    where: { practitionerId, patientId: { in: Object.values(PATIENT_IDS) } },
    orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
  });
  for (const s of sessions.filter((s) => s.patientId === PATIENT_IDS.thomas)) {
    await prisma.consultation.update({
      where: { id: s.id },
      data: { discountKind: ShareKind.PERCENT, discountValue: 20, discountReason: 'tarif étudiant' },
    });
  }
  // Discount and payer on the same session: 50 € − 10 € = 40 €, 20 € by the mutuelle, 20 € for Marie
  const lastOfMarie = sessions.filter((s) => s.patientId === PATIENT_IDS.marie).at(-1);
  if (lastOfMarie) {
    await prisma.consultation.update({
      where: { id: lastOfMarie.id },
      data: { discountKind: ShareKind.AMOUNT, discountValue: 1000, discountReason: 'geste' },
    });
  }
  const offered = sessions.filter((s) => s.patientId === PATIENT_IDS.claire)[2];
  if (offered) {
    await prisma.consultation.update({
      where: { id: offered.id },
      data: { discountKind: ShareKind.PERCENT, discountValue: 100, discountReason: 'séance offerte' },
    });
  }
  // The split of every session, one after the other (the covered ones count)
  for (const { id } of sessions) {
    const s = await prisma.consultation.findUniqueOrThrow({ where: { id } });
    await prisma.consultation.update({ where: { id }, data: await splitColumns(prisma, s) });
  }

  const from = firstOfMonth(bilanDay);
  const to = lastOfMonth(bilanDay);
  const [year, month] = to.split('-').map(Number);
  return { payerId: mutuelle.id, from, to, issuedAt: new Date(Date.UTC(year, month, 1, 9)) };
}

/**
 * Martine's reports to her GP: the first one, sent after the bilan, and today's draft, pre-filled
 * from her file by the app (lot 10), so the recap says « Compte rendu : à faire ».
 */
async function seedGpReports(patientId: string, practitionerId: string) {
  const sentOn = at(-57);
  await prisma.gpReport.create({
    data: {
      patientId,
      authorId: practitionerId,
      date: dayOf(sentOn),
      status: GpReportStatus.SENT,
      sentAt: at(-57, 18),
      content: [
        'Dr Laurent Garnier',
        `Aix-en-Provence, le ${sentOn.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}`,
        'Objet : bilan diététique de Mme Martine Roux',
        'Docteur,',
        'J’ai reçu Mme Martine Roux, 56 ans, pour un bilan diététique. Elle souhaite perdre le poids pris depuis la ménopause (79 kg, IMC 31,25) et améliorer son bilan lipidique.',
        'Nous avons convenu d’un suivi mensuel, centré sur le rythme des repas et le grignotage lié au stress au travail.',
        'Je vous tiendrai informé de son évolution.',
        'Je vous prie d’agréer, Docteur, l’expression de mes salutations distinguées.',
        'Valérie Dupont\nDiététicienne nutritionniste',
      ].join('\n\n'),
    },
  });
  const reports = new GpReportsService(prisma as any, new PatientAccessService(prisma as any));
  await reports.create({ id: practitionerId, role: UserRole.PRATICIENNE }, patientId, {});
}

/**
 * A past appointment of its type, in its practice, and its session (a row of her follow-up
 * sheet), with what was recorded.
 */
async function createSession(
  patientId: string,
  practitionerId: string,
  formulas: Formulas,
  practiceId: string,
  isFirst: boolean,
  s: SessionSeed,
) {
  const date = at(-s.daysAgo, 10);
  const label = isFirst ? 'Bilan' : 'Suivi';
  const formulaId = isFirst ? formulas.bilan : formulas.suivi;
  const duration = isFirst ? DURATION.bilan : DURATION.suivi;
  const appointment = await prisma.appointment.create({
    data: {
      patientId,
      practitionerId,
      startAt: date,
      endAt: new Date(date.getTime() + duration * 60 * 1000),
      duration,
      type: AppointmentType.IN_PERSON,
      status: AppointmentStatus.COMPLETED,
      formulaId,
      practiceId,
    },
  });
  const session = await prisma.consultation.create({
    data: {
      patientId,
      practitionerId,
      appointmentId: appointment.id,
      date,
      practiceId,
      formulaId,
      formulaLabel: label,
      priceCents: isFirst ? 6000 : 5000,
      paymentMethod: s.paymentMethod,
      habits: s.habits,
      sessionWork: s.sessionWork,
      advice: s.advice,
    },
  });
  const consultationId = session.id;

  const measurements = { ...s.measurements, ...(s.weight ? { WEIGHT: s.weight } : {}) };
  for (const [type, value] of Object.entries(measurements)) {
    await prisma.measurement.create({
      data: { patientId, consultationId, type: type as MetricType, value, measuredAt: dayOf(date) },
    });
  }
  for (const [field, content] of Object.entries(s.file ?? {})) {
    await prisma.fileEntry.create({
      data: { patientId, consultationId, field: field as FileField, content, date: dayOf(date), createdAt: date },
    });
  }
  for (const e of s.events ?? []) {
    await prisma.lifeEvent.create({
      data: { patientId, consultationId, date: dayOf(at(-e.daysAgo)), title: e.title, category: e.category },
    });
  }
}

/** A measurement taken outside a session (a weight she was told, a height from the health booklet). */
async function addMeasurement(patientId: string, type: MetricType, value: number, date: Date, note?: string) {
  await prisma.measurement.create({ data: { patientId, type, value, measuredAt: dayOf(date), note } });
}

/** `years` (and `days`) after a birth date. */
const yearsAfter = (birth: Date, years: number, days = 0) =>
  new Date(Date.UTC(birth.getUTCFullYear() + years, birth.getUTCMonth(), birth.getUTCDate() + days));

/** Her practices, set once the practitioner exists (patients are followed in one practice each). */
let practices: Practices;

async function createFollowUp(
  patientId: string,
  practitionerId: string,
  formulas: Formulas,
  sessions: SessionSeed[],
  place: keyof Practices = 'aix',
) {
  const ordered = [...sessions].sort((a, b) => b.daysAgo - a.daysAgo);
  for (const [index, s] of ordered.entries()) {
    await createSession(patientId, practitionerId, formulas, practices[place], index === 0, s);
  }
}

/** Refuses a production database: demo data never goes there. */
function assertNotProduction() {
  const url = process.env.DATABASE_URL ?? '';
  let database = '';
  try {
    database = decodeURIComponent(new URL(url).pathname.replace(/^\//, ''));
  } catch {
    throw new Error('DATABASE_URL is missing or invalid');
  }
  if (/prod/i.test(database)) {
    throw new Error(`Refusing to seed the database « ${database} »: demo data never goes to production`);
  }
}

/** The practitioner the demo patients belong to: an existing account on staging, else the demo one. */
async function demoPractitioner() {
  const email = process.env.SEED_PRACTITIONER_EMAIL?.trim().toLowerCase();
  if (email) {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || user.role !== UserRole.PRATICIENNE || !user.isActive) {
      throw new Error(`SEED_PRACTITIONER_EMAIL: no active practitioner account for ${email}`);
    }
    return { pract: user, demoAccounts: false };
  }

  await upsertUser('admin@vp-dietetic.fr', {
    firstName: 'Paul',
    lastName: 'Administrateur',
    role: UserRole.ADMIN,
  });
  const pract = await upsertUser('praticienne@vp-dietetic.fr', {
    firstName: 'Valérie',
    lastName: 'Dupont',
    role: UserRole.PRATICIENNE,
    phone: '06 12 34 56 78',
  });
  await upsertUser('assistante@vp-dietetic.fr', {
    firstName: 'Sophie',
    lastName: 'Martin',
    role: UserRole.ASSISTANTE,
  });
  return { pract, demoAccounts: true };
}

async function main() {
  assertNotProduction();
  console.log('🌱 Seeding database...');

  // ── Users ───────────────────────────────────────────────────────────────────
  const { pract, demoAccounts } = await demoPractitioner();
  const formulas = await upsertFormulas(pract.id);
  await upsertActivity(pract.id);
  practices = await upsertPractices(pract.id);
  console.log('✅ Users, activity, practices and formulas');

  // ── Patients ────────────────────────────────────────────────────────────────
  await resetDemoPatients(pract.id);
  const patient = (id: string, data: Omit<Parameters<typeof prisma.patient.create>[0]['data'], 'practitionerId'>) =>
    prisma.patient.create({ data: { ...data, id, practitionerId: pract.id } as any });

  // The test case of § 3.1: woman, 56 (birthday 90 days ago, so every session sees 56), 1.59 m
  await patient(PATIENT_IDS.martine, {
    firstName: 'Martine',
    lastName: 'Roux',
    sex: Sex.F,
    dateOfBirth: bornYearsAgo(56, 90),
    email: 'martine.roux@example.com',
    phone: '06 21 43 65 87',
    address: '12 rue des Lilas',
    city: 'Montpellier',
    zipCode: '34000',
    familySituation: 'Mariée, deux enfants adultes',
    profession: 'Secrétaire médicale',
    gpName: 'Dr Laurent Garnier',
    referralSource: 'Médecin traitant',
    consultationReason: 'Perte de poids (+15 kg depuis la ménopause), cholestérol un peu élevé.',
    createdAt: at(-65),
  });
  await createFollowUp(PATIENT_IDS.martine, pract.id, formulas, [
    {
      daysAgo: 60,
      paymentMethod: PaymentMethod.CHECK,
      weight: 79,
      measurements: { HEIGHT: 159, WAIST: 98 },
      habits:
        "Saute le petit-déjeuner. Grignotage sucré l'après-midi au bureau (biscuits, bonbons). Dîner copieux vers 21 h.",
      sessionWork:
        "Bilan : histoire du poids, rythme des repas, motivation. Explication de l'équilibre alimentaire et des signaux de faim.",
      advice:
        'Petit-déjeuner chaque matin (pain complet, laitage, fruit). Collation à 16 h : un fruit et quelques amandes. Dîner plus léger, avec des légumes.',
      file: {
        HEALTH: 'Hypertension traitée (amlodipine). Arthrose des genoux.',
        FAMILY_HISTORY: 'Mère diabétique de type 2. Père : infarctus à 62 ans.',
        PSYCHOLOGY: 'Grignotage lié au stress au travail. Dort bien.',
        PHYSICAL_ACTIVITY: 'Marche 20 minutes le week-end. Plus de sport depuis 10 ans.',
        WEIGHT_HISTORY:
          'Prise de 15 kg depuis la ménopause. Régime hyperprotéiné en 2019 : −8 kg, repris en un an.',
        ALLERGIES: 'Aucune connue.',
        BLOOD_GLUCOSE: 'Glycémie à jeun 1,08 g/L (bilan sanguin de septembre).',
        CHOLESTEROL_TRIGLYCERIDES: 'LDL 1,45 g/L, triglycérides 1,60 g/L (bilan sanguin de septembre).',
        AVERSIONS: "N'aime pas les légumes cuits, sauf en soupe. Pas de poisson.",
        TASTES: 'Aime les fruits, le fromage, les plats en sauce.',
      },
    },
    {
      daysAgo: 30,
      paymentMethod: PaymentMethod.CARD,
      weight: 78.2,
      habits:
        'Petit-déjeuner pris 5 jours sur 7. Grignotage en baisse, sauf les jours de forte charge au travail.',
      sessionWork: "Travail sur la faim et l'envie de manger. Repérage des situations de grignotage.",
      advice: 'Garder le petit-déjeuner. Préparer la collation la veille. Légumes en soupe le soir.',
      file: { TASTES: 'Aime les fruits, le fromage, les plats en sauce. Découvre les soupes de légumes maison.' },
      events: [{ daysAgo: 40, title: "Reprise de l'aquagym", category: LifeEventCategory.HEALTH }],
    },
    {
      daysAgo: 7,
      paymentMethod: PaymentMethod.NONE,
      weight: 76.5,
      measurements: { WAIST: 95 },
      habits: 'Plus de grignotage au bureau. Dîner vers 20 h, plus léger. Se sent moins fatiguée.',
      sessionWork: 'Point sur les repas au restaurant et les invitations. Travail sur les portions.',
      advice: 'Au restaurant : une entrée ou un dessert, pas les deux. Continuer la marche et l’aquagym.',
      file: { PHYSICAL_ACTIVITY: 'Marche 30 minutes trois fois par semaine, aquagym le mardi.' },
    },
  ]);
  // Her weight history before the follow-up, entered at the bilan (« Histoire du poids et régimes »)
  const martineBirth = bornYearsAgo(56, 90);
  const martineHistory: [number, number, number, string][] = [
    // age, days after the birthday, kg, note
    [45, 30, 64, 'Avant la ménopause'],
    [49, 120, 76, 'Début du régime hyperprotéiné'],
    [49, 270, 68, 'Fin du régime : −8 kg'],
    [50, 280, 77, 'Poids repris en un an'],
  ];
  for (const [age, days, kg, note] of martineHistory) {
    await addMeasurement(PATIENT_IDS.martine, MetricType.WEIGHT, kg, yearsAfter(martineBirth, age, days), note);
  }
  for (const [age, days, title] of [
    [47, 60, 'Ménopause'],
    [49, 120, 'Régime hyperprotéiné'],
  ] as const) {
    await prisma.lifeEvent.create({
      data: { patientId: PATIENT_IDS.martine, date: yearsAfter(martineBirth, age, days), title, category: LifeEventCategory.HEALTH },
    });
  }
  await seedGpReports(PATIENT_IDS.martine, pract.id);

  await patient(PATIENT_IDS.marie, {
    firstName: 'Marie',
    lastName: 'Dubois',
    sex: Sex.F,
    dateOfBirth: new Date('1985-03-15'),
    email: 'marie.dubois@example.com',
    phone: '06 12 34 56 78',
    city: 'Paris',
    zipCode: '75011',
    familySituation: 'En couple, deux enfants (4 ans et 1 an)',
    profession: 'Comptable',
    gpName: 'Dr Anne Lefèvre',
    referralSource: 'Médecin traitant',
    consultationReason: 'Perte de poids après sa deuxième grossesse (+12 kg), fatigue, grignotage le soir.',
    createdAt: at(-130),
  });
  await createFollowUp(PATIENT_IDS.marie, pract.id, formulas, [
    {
      daysAgo: 120,
      paymentMethod: PaymentMethod.CARD,
      weight: 82,
      measurements: { HEIGHT: 165, WAIST: 96 },
      habits: 'Saute le petit-déjeuner, grignote en rentrant du travail et le soir. Dort 6 h.',
      sessionWork: 'Bilan, rythme de vie avec deux jeunes enfants.',
      advice: 'Introduire un petit-déjeuner simple. Noter les grignotages pendant 2 semaines.',
      file: {
        PSYCHOLOGY: 'Mange pour décompresser le soir. Fatigue.',
        PHYSICAL_ACTIVITY: 'Aucune activité physique depuis la grossesse.',
        WEIGHT_HISTORY: '+12 kg après la deuxième grossesse, jamais de régime.',
        AVERSIONS: 'Les endives, le céleri.',
      },
    },
    {
      daysAgo: 90,
      paymentMethod: PaymentMethod.CARD,
      weight: 79.5,
      habits: 'Petit-déjeuner pris presque tous les jours. Grignotage du soir toujours présent.',
      sessionWork: 'Travail sur les émotions et la fatigue du soir.',
      advice: 'Préparer une collation à 17 h pour arriver moins affamée le soir.',
      events: [{ daysAgo: 100, title: 'Reprise du travail', category: LifeEventCategory.WORK }],
    },
    {
      daysAgo: 60,
      paymentMethod: PaymentMethod.TRANSFER,
      weight: 79.8,
      habits: 'Période difficile, retour du grignotage.',
      sessionWork: 'Écoute, déculpabilisation.',
      advice: 'Ne pas culpabiliser, garder la structure des repas. Revoir dans 4 semaines.',
      events: [{ daysAgo: 68, title: 'Décès de sa grand-mère', category: LifeEventCategory.FAMILY }],
    },
    {
      daysAgo: 30,
      paymentMethod: PaymentMethod.CARD,
      weight: 76.4,
      measurements: { WAIST: 90 },
      habits: 'Reprise de la dynamique, grignotage en net recul.',
      sessionWork: 'Organisation des dîners en famille.',
      advice: 'Continuer le pilates. Introduire des légumes au dîner.',
      file: { PHYSICAL_ACTIVITY: 'Pilates une fois par semaine et marche le week-end.' },
    },
    {
      daysAgo: 7,
      paymentMethod: PaymentMethod.CASH,
      weight: 74.2,
      measurements: { WAIST: 87 },
      habits: 'Très bonne évolution, plus en énergie. Dîners équilibrés 4 soirs sur 7.',
      sessionWork: 'Consolidation, anticipation des fêtes.',
      advice: 'Maintenir. Prochain point dans 3 semaines.',
    },
  ], 'marseille');

  await patient(PATIENT_IDS.thomas, {
    firstName: 'Thomas',
    lastName: 'Leroy',
    sex: Sex.M,
    dateOfBirth: new Date('1992-07-22'),
    email: 'thomas.leroy@example.com',
    phone: '06 98 76 54 32',
    city: 'Lyon',
    familySituation: 'Célibataire',
    profession: 'Kinésithérapeute',
    consultationReason: 'Sportif (trail), veut gagner en masse musculaire sans prendre de gras.',
    createdAt: at(-50),
  });
  await createFollowUp(PATIENT_IDS.thomas, pract.id, formulas, [
    {
      daysAgo: 45,
      paymentMethod: PaymentMethod.CARD,
      weight: 68,
      measurements: { HEIGHT: 180, BODY_FAT: 12, MUSCLE_MASS: 55.5 },
      habits: 'Végétarien. Environ 1 g de protéines par kg, 3 repas, pas de collation.',
      sessionWork: "Calcul des besoins selon le volume d'entraînement (8 h par semaine).",
      advice: "Augmenter les légumineuses et produits laitiers, collation dans l'heure après l'entraînement.",
      file: {
        PHYSICAL_ACTIVITY: 'Trail 4 fois par semaine, 8 h au total.',
        TASTES: 'Végétarien depuis 5 ans. Aime les currys, le houmous.',
      },
    },
    {
      daysAgo: 14,
      paymentMethod: PaymentMethod.CARD,
      weight: 69.5,
      measurements: { BODY_FAT: 12.2, MUSCLE_MASS: 56.8 },
      habits: 'Bonne adhésion, +1,5 kg. Fatigue en fin de semaine.',
      sessionWork: 'Répartition des glucides autour des sorties longues.',
      advice: 'Ajouter des féculents la veille des sorties longues.',
    },
  ]);

  await patient(PATIENT_IDS.claire, {
    firstName: 'Claire',
    lastName: 'Bernard',
    sex: Sex.F,
    dateOfBirth: new Date('1997-11-05'),
    email: 'claire.bernard@example.com',
    phone: '07 11 22 33 44',
    city: 'Paris',
    profession: 'Étudiante en master',
    consultationReason: 'Crises d’hyperphagie, anxiété autour de la nourriture.',
    createdAt: at(-120),
  });
  await createFollowUp(PATIENT_IDS.claire, pract.id, formulas, [
    {
      daysAgo: 110,
      paymentMethod: PaymentMethod.CHECK,
      weight: 71,
      measurements: { HEIGHT: 168 },
      habits: 'Crises 3 à 4 fois par semaine, le soir, souvent après une journée de restriction.',
      sessionWork: 'Bilan, mise en lien restriction et crises.',
      advice: 'Trois repas réguliers, ne pas sauter de repas. Carnet de sensations.',
      file: {
        ALLERGIES: 'Arachides (allergie sévère, stylo d’adrénaline).',
        PSYCHOLOGY: 'Anxiété forte, culpabilité après les crises.',
      },
    },
    {
      daysAgo: 85,
      paymentMethod: PaymentMethod.CHECK,
      weight: 70.5,
      habits: 'Crises moins fréquentes (2 par semaine).',
      sessionWork: 'Lecture du carnet de sensations.',
      advice: 'Continuer la régularité. Introduire une collation l’après-midi.',
      file: { PSYCHOLOGY: 'Anxiété forte. Suivi psychologique commencé, culpabilité en baisse.' },
      events: [{ daysAgo: 95, title: 'Début d’un suivi psychologique' }],
    },
    {
      daysAgo: 63,
      paymentMethod: PaymentMethod.NONE,
      weight: 70,
      habits: 'Stabilisation, une crise sur les 3 dernières semaines.',
      sessionWork: 'Manger en pleine conscience, sans écran.',
      advice: 'Revoir dans un mois.',
    },
  ]);

  await patient(PATIENT_IDS.emma, {
    firstName: 'Emma',
    lastName: 'Petit',
    sex: Sex.F,
    dateOfBirth: new Date('2010-02-14'),
    phone: '06 55 44 33 22',
    city: 'Versailles',
    familySituation: 'Vit avec ses parents, une sœur',
    profession: 'Collégienne',
    referralSource: 'Pédiatre',
    consultationReason: 'Adolescente, prise de poids rapide depuis un an. Vient avec sa mère.',
    createdAt: at(-3),
  });

  // Only his age is known: an estimated birth year is stored
  await patient(PATIENT_IDS.lucas, {
    firstName: 'Lucas',
    lastName: 'Moreau',
    sex: Sex.M,
    dateOfBirth: estimatedBirth(52),
    birthDateEstimated: true,
    email: 'lucas.moreau@example.com',
    city: 'Nanterre',
    profession: 'Chauffeur livreur',
    gpName: 'Dr Karim Benali',
    referralSource: 'Médecin traitant',
    consultationReason: 'Diabète de type 2 découvert il y a 6 mois, surpoids.',
    createdAt: at(-30),
  });
  await createFollowUp(PATIENT_IDS.lucas, pract.id, formulas, [
    {
      daysAgo: 21,
      paymentMethod: PaymentMethod.CARD,
      weight: 98,
      measurements: { HEIGHT: 175, WAIST: 112 },
      habits: '1 L de soda par jour, déjeuner sandwich ou fast-food dans le camion.',
      sessionWork: 'Bilan, explication de l’index glycémique.',
      advice: 'Remplacer le soda par de l’eau gazeuse. Ajouter des légumes au déjeuner.',
      file: {
        HEALTH: 'Diabète de type 2, metformine depuis 6 mois.',
        BLOOD_GLUCOSE: 'HbA1c 7,8 % (il y a 2 mois).',
        AVERSIONS: 'Pas de porc.',
      },
      events: [{ daysAgo: 180, title: 'Début de la metformine', category: LifeEventCategory.TREATMENT }],
    },
    {
      daysAgo: 0,
      paymentMethod: PaymentMethod.NONE,
      weight: 96.4,
      habits: 'Soda arrêté en semaine.',
      sessionWork: '',
      advice: '',
    },
  ], 'marseille');
  // A child: 10 years old (birthday 120 days ago), heights and weights from his health booklet, then
  // the follow-up. His BMI is placed on the IOTF curves with the height of each date (§ 3.1).
  const hugoBirth = bornYearsAgo(10, 120);
  await patient(PATIENT_IDS.hugo, {
    firstName: 'Hugo',
    lastName: 'Lefèvre',
    sex: Sex.M,
    dateOfBirth: hugoBirth,
    phone: '06 78 12 34 90',
    city: 'Montpellier',
    familySituation: 'Vit avec ses parents et son petit frère',
    profession: 'Élève de CM2',
    gpName: 'Dr Anne Morel (pédiatre)',
    referralSource: 'Pédiatre',
    consultationReason: 'Prise de poids depuis deux ans, grignotage au goûter et devant les écrans. Vient avec son père.',
    createdAt: at(-50),
  });
  const booklet: [number, number, number][] = [
    // age, cm, kg
    [6, 116, 21],
    [7, 122, 24.5],
    [8, 127, 29],
    [9, 132, 34],
  ];
  for (const [age, cm, kg] of booklet) {
    const date = yearsAfter(hugoBirth, age, 15);
    await addMeasurement(PATIENT_IDS.hugo, MetricType.HEIGHT, cm, date, 'Carnet de santé');
    await addMeasurement(PATIENT_IDS.hugo, MetricType.WEIGHT, kg, date, 'Carnet de santé');
  }
  await prisma.lifeEvent.create({
    data: {
      patientId: PATIENT_IDS.hugo,
      date: yearsAfter(hugoBirth, 8, 200),
      title: 'Arrêt du football (entorse)',
      category: LifeEventCategory.HEALTH,
    },
  });
  await createFollowUp(PATIENT_IDS.hugo, pract.id, formulas, [
    {
      daysAgo: 45,
      paymentMethod: PaymentMethod.CARD,
      weight: 39,
      measurements: { HEIGHT: 138 },
      habits: 'Goûter en rentrant de l’école devant la télévision (gâteaux, jus de fruits). Cantine le midi.',
      sessionWork: 'Bilan avec son père : rythme des repas, écrans, activité. Courbe de corpulence expliquée.',
      advice: 'Goûter à table, sans écran : un fruit, un laitage, du pain. Eau plutôt que jus.',
      file: {
        HEALTH: 'Pas de traitement. Asthme léger dans la petite enfance.',
        FAMILY_HISTORY: 'Père en surpoids. Grand-père diabétique de type 2.',
        PHYSICAL_ACTIVITY: 'Plus de football depuis son entorse. Vélo le week-end.',
        WEIGHT_HISTORY: 'Courbe de corpulence qui monte depuis l’âge de 8 ans (carnet de santé).',
        ALLERGIES: 'Aucune connue.',
        AVERSIONS: 'N’aime pas les légumes verts, sauf les haricots.',
        TASTES: 'Aime les pâtes, les fruits, les yaourts.',
      },
    },
    {
      daysAgo: 10,
      paymentMethod: PaymentMethod.CARD,
      weight: 38.6,
      measurements: { HEIGHT: 139 },
      habits: 'Goûter à table la plupart du temps. A repris le vélo avec son frère.',
      sessionWork: 'Point sur les goûters et les sorties. Idées de goûters qu’il aime.',
      advice: 'Continuer le goûter à table. S’inscrire à une activité sportive à la rentrée.',
    },
  ]);
  console.log('✅ Patients and their files');

  // ── Upcoming appointments ───────────────────────────────────────────────────
  // Each one with its type (and so its duration) and, in person, its practice
  const upcoming: {
    patientId: string;
    startAt: Date;
    type: AppointmentType;
    status: AppointmentStatus;
    formula: keyof Formulas;
    place?: keyof Practices;
    reason?: string;
  }[] = [
    { patientId: PATIENT_IDS.thomas, startAt: at(0, 14), type: AppointmentType.VIDEO, status: AppointmentStatus.CONFIRMED, formula: 'suivi' },
    { patientId: PATIENT_IDS.martine, startAt: at(0, 9), type: AppointmentType.IN_PERSON, status: AppointmentStatus.CONFIRMED, formula: 'suivi', place: 'aix', reason: 'Apporte ses dernières analyses' },
    { patientId: PATIENT_IDS.martine, startAt: at(21, 9), type: AppointmentType.IN_PERSON, status: AppointmentStatus.SCHEDULED, formula: 'suivi', place: 'aix' },
    { patientId: PATIENT_IDS.marie, startAt: at(14, 9), type: AppointmentType.IN_PERSON, status: AppointmentStatus.SCHEDULED, formula: 'suivi', place: 'marseille' },
    { patientId: PATIENT_IDS.emma, startAt: at(1, 17), type: AppointmentType.IN_PERSON, status: AppointmentStatus.CONFIRMED, formula: 'bilan', place: 'marseille' },
    { patientId: PATIENT_IDS.lucas, startAt: at(21, 11), type: AppointmentType.PHONE, status: AppointmentStatus.SCHEDULED, formula: 'suivi' },
  ];
  for (const { formula, place, ...a } of upcoming) {
    const duration = DURATION[formula];
    await prisma.appointment.create({
      data: {
        ...a,
        practitionerId: pract.id,
        formulaId: formulas[formula],
        practiceId: place ? practices[place] : null,
        duration,
        endAt: new Date(a.startAt.getTime() + duration * 60 * 1000),
      },
    });
  }
  console.log('✅ Upcoming appointments');

  // ── Payers, discounts and invoices ──────────────────────────────────────────
  const payerInvoice = await seedPayers(pract.id);
  await seedInvoices(pract.id, payerInvoice);

  // ── Tasks ───────────────────────────────────────────────────────────────────
  const tasks = [
    { patientId: PATIENT_IDS.martine, title: 'Relire et envoyer le compte rendu au Dr Garnier', priority: TaskPriority.HIGH, dueAt: at(2) },
    { patientId: PATIENT_IDS.marie, title: 'Envoyer des idées de dîners rapides', priority: TaskPriority.MEDIUM, dueAt: at(3) },
    { patientId: PATIENT_IDS.lucas, title: 'Demander la dernière HbA1c au médecin', priority: TaskPriority.HIGH, dueAt: at(5) },
    { patientId: PATIENT_IDS.claire, title: 'Relancer pour un rendez-vous', priority: TaskPriority.HIGH, dueAt: at(-2) },
  ];
  for (const t of tasks) {
    await prisma.task.create({
      data: { ...t, createdById: pract.id, assignedToId: pract.id, status: TaskStatus.PENDING },
    });
  }

  // ── Consents ────────────────────────────────────────────────────────────────
  for (const id of Object.values(PATIENT_IDS)) {
    await prisma.consent.create({
      data: { patientId: id, type: 'health_data', version: '1.0', givenAt: at(-130), evidence: 'Formulaire signé au cabinet' },
    });
  }

  const accounts = demoAccounts
    ? `Comptes (pas de mot de passe) :
  admin@vp-dietetic.fr       (ADMIN)
  praticienne@vp-dietetic.fr (PRATICIENNE)
  assistante@vp-dietetic.fr  (ASSISTANTE)
En local, avec DEV_LOGIN=true dans apps/api/.env : « Connexion de développement » sur la page
de connexion, avec une de ces adresses.`
    : `Données rattachées au compte ${pract.email} (connexion Google).`;

  console.log(`
✅ Seed terminé

${accounts}

7 patients suivis par Valérie Dupont (Bilan 60 €, 1 h ; Suivi 50 €, 45 min), à Aix (cabinet par
défaut) et à Marseille (Marie Dubois, Lucas Moreau), dont Martine Roux,
le cas de test des calculs (femme, 56 ans, 1,59 m, 79 → 78,2 → 76,5 kg) avec son histoire du
poids avant le suivi, et Hugo Lefèvre, 10 ans, dont la taille suit la croissance.
Séances passées facturées (sauf les deux dernières), une facture corrigée par un avoir.
La Mutuelle Horizon Santé prend en charge Martine (60 %) et Marie (20 € par séance) : sa facture
du mois du bilan de Martine est faite, le mois suivant est à facturer. Thomas a une remise
étudiante, Claire une séance offerte.
  `);
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
