import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { AppointmentStatus, Prisma, User, UserRole } from '@prisma/client';

import { AccessUser, PatientAccessService } from '../../common/access/patient-access.service';
import { dateRange, flip, inRange, range } from '../../common/table/table-query';
import type { SortDir, TableSortKey } from '../../common/table/table-sort';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { type Bmi, estimatedBirthDate } from '../patient-file/calculations';
import { PatientFileService } from '../patient-file/patient-file.service';

import { CreatePatientDto } from './dto/create-patient.dto';
import { PatientQueryDto } from './dto/patient-query.dto';
import { UpdatePatientDto } from './dto/update-patient.dto';

const PATIENT_SELECT = {
  id: true,
  practitionerId: true,
  firstName: true,
  lastName: true,
  sex: true,
  dateOfBirth: true,
  birthDateEstimated: true,
  email: true,
  phone: true,
  address: true,
  city: true,
  zipCode: true,
  familySituation: true,
  profession: true,
  gpName: true,
  consultationReason: true,
  referralSource: true,
  archivedAt: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.PatientSelect;

const byDate = { date: 'asc' } as const;

/** What the right-of-access export holds (PatientsService.exportAll), oldest records first. */
const PATIENT_EXPORT_SELECT = {
  ...PATIENT_SELECT,
  id: false,
  practitionerId: false,
  practitioner: { select: { firstName: true, lastName: true, practice: { select: { practiceName: true } } } },
  consents: { select: { type: true, version: true, givenAt: true, revokedAt: true, evidence: true }, orderBy: { givenAt: 'asc' } },
  appointments: {
    select: { startAt: true, duration: true, type: true, status: true, reason: true, cancelReason: true },
    orderBy: { startAt: 'asc' },
  },
  consultations: {
    select: {
      date: true,
      formulaLabel: true,
      habits: true,
      sessionWork: true,
      advice: true,
      priceCents: true,
      discountCents: true,
      discountReason: true,
      payerCents: true,
      patientCents: true,
      paymentMethod: true,
      payer: { select: { name: true } },
      // The payer invoices that list this session (her name is on them)
      invoiceLines: { select: { amountCents: true, invoice: { select: { number: true, issuedAt: true, currency: true } } } },
    },
    orderBy: byDate,
  },
  measurements: { select: { measuredAt: true, type: true, value: true, note: true }, orderBy: { measuredAt: 'asc' } },
  fileEntries: { select: { date: true, field: true, content: true }, orderBy: byDate },
  lifeEvents: { select: { date: true, category: true, title: true }, orderBy: byDate },
  gpReports: { select: { date: true, status: true, sentAt: true, content: true }, orderBy: byDate },
  documents: {
    where: { deletedAt: null },
    select: { createdAt: true, name: true, type: true, description: true },
    orderBy: { createdAt: 'asc' },
  },
  tasks: {
    select: { createdAt: true, title: true, description: true, status: true, dueAt: true },
    orderBy: { createdAt: 'asc' },
  },
  coverages: {
    select: {
      payer: { select: { name: true } },
      kind: true,
      value: true,
      maxSessions: true,
      startDate: true,
      endDate: true,
      coverageNumber: true,
    },
    orderBy: { createdAt: 'asc' },
  },
  invoices: {
    select: {
      number: true,
      type: true,
      issuedAt: true,
      serviceLabel: true,
      serviceDate: true,
      amountCents: true,
      currency: true,
      paymentMethod: true,
      cancelledAt: true,
    },
    orderBy: { issuedAt: 'asc' },
  },
} satisfies Prisma.PatientSelect;

/** Profile fields that are health data, hidden from record-only access. */
const CLINICAL_FIELDS = ['consultationReason', 'bmi'] as const;

/** An appointment that took place: not a future, cancelled or missed one. */
const TOOK_PLACE = () =>
  ({
    startAt: { lte: new Date() },
    status: { notIn: [AppointmentStatus.CANCELLED, AppointmentStatus.NO_SHOW] },
  }) satisfies Prisma.AppointmentWhereInput;

const LIST_SELECT = {
  ...PATIENT_SELECT,
  // Last appointment that took place
  appointments: {
    where: TOOK_PLACE(),
    select: { startAt: true, status: true },
    orderBy: { startAt: 'desc' },
    take: 1,
  },
} satisfies Prisma.PatientSelect;

type PatientSortKey = TableSortKey<'patients'>;

const BY_NAME: Prisma.PatientOrderByWithRelationInput[] = [{ lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }];

/**
 * The database order of a sort key (whitelisted by the DTO), then the name and the id so that
 * pages never overlap. Age: the older, the earlier the birth date. Empty values go last.
 */
export function patientOrder(sort: PatientSortKey, dir: SortDir): Prisma.PatientOrderByWithRelationInput[] {
  switch (sort) {
    case 'age':
      return [{ dateOfBirth: { sort: flip(dir), nulls: 'last' } }, ...BY_NAME];
    case 'phone':
      return [{ phone: { sort: dir, nulls: 'last' } }, ...BY_NAME];
    case 'archivedAt':
      return [{ archivedAt: { sort: dir, nulls: 'last' } }, ...BY_NAME];
    case 'name':
      return [{ lastName: dir }, { firstName: dir }, { id: 'asc' }];
    default:
      // Computed columns (BMI, last appointment) are sorted after reading: name order first
      return BY_NAME;
  }
}

/** Birth dates of the patients aged between min and max years today (both included). */
export function ageBounds(min?: number, max?: number, today = new Date()): { lte?: Date; gt?: Date } | null {
  if (min === undefined && max === undefined) return null;
  const yearsAgo = (years: number) => {
    const day = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    day.setUTCFullYear(day.getUTCFullYear() - years);
    return day;
  };
  return {
    ...(min !== undefined ? { lte: yearsAgo(min) } : {}),
    ...(max !== undefined ? { gt: yearsAgo(max + 1) } : {}),
  };
}

@Injectable()
export class PatientsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: PatientAccessService,
    private readonly file: PatientFileService,
    private readonly audit: AuditService,
  ) {}

  /**
   * Her patients, a page at a time, sorted and filtered by the list's columns (keys checked by
   * the DTO against the whitelist). Most columns are sorted by the database; the last appointment
   * and the BMI are computed, so a sort or a filter on them computes them for every patient that
   * matches the other filters, then cuts the page (a practice has hundreds of patients, not
   * millions). The BMI is health data: only a practitioner sorts or filters by it.
   */
  async findAll(user: User, query: PatientQueryDto) {
    const { page = 1, limit = 20, archived = false, sort = 'name', dir = 'asc' } = query;
    const seesBmi = user.role === UserRole.PRATICIENNE;
    const bmiRange = seesBmi ? range(query.bmiMin, query.bmiMax) : null;
    const lastRange = dateRange(query.lastAppointmentFrom, query.lastAppointmentTo);
    const where = this.listWhere(user, query, archived);

    const computedSort = sort === 'lastAppointmentAt' || (sort === 'bmi' && seesBmi);
    if (computedSort || bmiRange || lastRange) {
      return this.findAllComputed(user, where, { page, limit, sort, dir, seesBmi, bmiRange, lastRange });
    }

    const [total, data] = await Promise.all([
      this.prisma.patient.count({ where }),
      this.prisma.patient.findMany({
        where,
        select: LIST_SELECT,
        orderBy: patientOrder(sort, dir),
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);
    return { data: await this.listRows(user, data), meta: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }

  private listWhere(user: User, query: PatientQueryDto, archived: boolean): Prisma.PatientWhereInput {
    const { search, name, phone } = query;
    const and: Prisma.PatientWhereInput[] = [];
    // Each word of the name filter is in the first or the last name (« dupont marie »)
    for (const word of (name ?? '').split(/\s+/).filter(Boolean)) {
      and.push({
        OR: [
          { firstName: { contains: word, mode: 'insensitive' } },
          { lastName: { contains: word, mode: 'insensitive' } },
        ],
      });
    }
    if (phone?.trim()) and.push({ phone: { contains: phone.trim(), mode: 'insensitive' } });
    const born = ageBounds(query.ageMin, query.ageMax);
    if (born) and.push({ dateOfBirth: born });
    const archivedOn = dateRange(query.archivedFrom, query.archivedTo);
    if (archivedOn) and.push({ archivedAt: archivedOn });

    return {
      deletedAt: null,
      archivedAt: archived ? { not: null } : null,
      ...this.access.patientScope(user, 'record'),
      ...(search
        ? {
            OR: [
              { firstName: { contains: search, mode: 'insensitive' } },
              { lastName: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
              { phone: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
      ...(and.length ? { AND: and } : {}),
    };
  }

  /** Sorted or filtered by the last appointment or the BMI: computed for every match, then paged. */
  private async findAllComputed(
    user: User,
    where: Prisma.PatientWhereInput,
    options: {
      page: number;
      limit: number;
      sort: PatientSortKey;
      dir: SortDir;
      seesBmi: boolean;
      bmiRange: { gte?: number; lte?: number } | null;
      lastRange: { gte?: Date; lte?: Date } | null;
    },
  ) {
    const { page, limit, sort, dir, seesBmi, bmiRange, lastRange } = options;
    // In name order: patients with the same value stay sorted by name
    const candidates = await this.prisma.patient.findMany({
      where,
      select: { id: true, practitionerId: true },
      orderBy: patientOrder(sort === 'bmi' || sort === 'lastAppointmentAt' ? 'name' : sort, dir),
    });
    const ids = candidates.map((p) => p.id);
    const needsLast = sort === 'lastAppointmentAt' || !!lastRange;
    const needsBmi = seesBmi && (sort === 'bmi' || !!bmiRange);
    const [last, bmi] = await Promise.all([
      needsLast ? this.lastAppointments(ids) : new Map<string, Date>(),
      needsBmi
        ? this.file.bmiFor(candidates.filter((p) => this.access.canAccess(user, p.practitionerId, 'full')).map((p) => p.id))
        : new Map<string, Bmi>(),
    ]);

    const value = (id: string): number | null =>
      sort === 'bmi' ? (bmi.get(id)?.value ?? null) : sort === 'lastAppointmentAt' ? (last.get(id)?.getTime() ?? null) : null;
    let matching = ids.filter((id) => {
      if (lastRange && !inRange(last.get(id)?.getTime(), lastRange.gte?.getTime(), lastRange.lte?.getTime())) return false;
      if (bmiRange && !inRange(bmi.get(id)?.value, bmiRange.gte, bmiRange.lte)) return false;
      return true;
    });
    if (sort === 'lastAppointmentAt' || (sort === 'bmi' && seesBmi)) {
      // Stable sort: ties keep the name order; no value goes last either way
      matching = [...matching].sort((a, b) => {
        const va = value(a);
        const vb = value(b);
        if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1;
        return dir === 'asc' ? va - vb : vb - va;
      });
    }

    const pageIds = matching.slice((page - 1) * limit, page * limit);
    const rows = pageIds.length
      ? await this.prisma.patient.findMany({ where: { id: { in: pageIds } }, select: LIST_SELECT })
      : [];
    const byId = new Map(rows.map((row) => [row.id, row]));
    const ordered = pageIds.map((id) => byId.get(id)).filter((row): row is (typeof rows)[number] => !!row);
    const total = matching.length;
    return { data: await this.listRows(user, ordered), meta: { total, page, limit, totalPages: Math.ceil(total / limit) } };
  }

  /** Each patient's last appointment that took place (not a future, cancelled or missed one). */
  private async lastAppointments(patientIds: string[]): Promise<Map<string, Date>> {
    if (patientIds.length === 0) return new Map();
    const groups = await this.prisma.appointment.groupBy({
      by: ['patientId'],
      where: { patientId: { in: patientIds }, ...TOOK_PLACE() },
      _max: { startAt: true },
    });
    return new Map(groups.flatMap((g) => (g._max.startAt ? [[g.patientId, g._max.startAt] as const] : [])));
  }

  private async listRows(user: User, data: Prisma.PatientGetPayload<{ select: typeof LIST_SELECT }>[]) {
    const bmi = await this.file.bmiFor(
      data.filter((p) => this.access.canAccess(user, p.practitionerId, 'full')).map((p) => p.id),
    );
    return data.map(({ appointments, ...p }) =>
      this.redact({ ...p, lastAppointmentAt: appointments[0]?.startAt ?? null, bmi: bmi.get(p.id) ?? null }, user),
    );
  }

  async findOne(id: string, user: User) {
    const patient = await this.prisma.patient.findUnique({
      where: { id, deletedAt: null },
      select: {
        ...PATIENT_SELECT,
        consents: { orderBy: { givenAt: 'desc' } },
        _count: {
          select: {
            appointments: true,
            consultations: true,
            documents: true,
            tasks: true,
          },
        },
      },
    });

    if (!patient) throw new NotFoundException('Patient introuvable');
    this.access.assertOwner(user, patient.practitionerId, 'record');

    const bmi = this.access.canAccess(user, patient.practitionerId, 'full')
      ? ((await this.file.bmiFor([patient.id])).get(patient.id) ?? null)
      : null;

    return this.redact({ ...patient, bmi }, user);
  }

  async create(dto: CreatePatientDto, user: User) {
    const { age, dateOfBirth, ...data } = dto;
    return this.prisma.patient.create({
      data: { ...data, ...birthDate(dateOfBirth, age), practitionerId: user.id },
      select: PATIENT_SELECT,
    });
  }

  async update(id: string, dto: UpdatePatientDto, user: User) {
    const patient = await this.findOneRaw(id);
    this.access.assertOwner(user, patient.practitionerId);

    const { age, dateOfBirth, ...data } = dto;
    return this.prisma.patient.update({
      where: { id },
      data: { ...data, ...birthDate(dateOfBirth, age) },
      select: PATIENT_SELECT,
    });
  }

  /** Archived patients leave the lists and the dashboard; their file stays as it is. */
  async setArchived(id: string, archived: boolean, user: User) {
    const patient = await this.findOneRaw(id);
    this.access.assertOwner(user, patient.practitionerId);
    return this.prisma.patient.update({
      where: { id },
      data: { archivedAt: archived ? (patient.archivedAt ?? new Date()) : null },
      select: PATIENT_SELECT,
    });
  }

  /** The audit trail of one patient's file, for their practitioner. */
  /**
   * Everything stored about a patient, for her right of access (RGPD art. 15, nLPD art. 25):
   * her file and every related record, clinical texts decrypted. Whitelisted fields: no
   * internal ids, storage paths or calendar sync state. Document files are listed, not included.
   */
  async exportAll(id: string, user: AccessUser) {
    await this.access.assertPatient(user, id);
    const patient = await this.prisma.patient.findUniqueOrThrow({ where: { id }, select: PATIENT_EXPORT_SELECT });
    return { ...patient, measurements: patient.measurements.map((m) => ({ ...m, value: Number(m.value) })) };
  }

  async accessLog(id: string, user: AccessUser) {
    await this.access.assertPatient(user, id);
    return this.audit.forPatient(id);
  }

  private async findOneRaw(id: string) {
    const patient = await this.prisma.patient.findUnique({
      where: { id, deletedAt: null },
    });
    if (!patient) throw new NotFoundException('Patient introuvable');
    return patient;
  }

  /** Drops clinical fields for users with record-only access (assistants). */
  private redact<T extends { practitionerId: string }>(patient: T, user: AccessUser) {
    if (this.access.canAccess(user, patient.practitionerId, 'full')) return patient;
    const record: Record<string, unknown> = { ...patient };
    for (const field of CLINICAL_FIELDS) delete record[field];
    return record as Omit<T, (typeof CLINICAL_FIELDS)[number]>;
  }
}

/**
 * The birth date to store: the given date, or an estimated one from a declared age
 * (docs/REFONTE.md § 3.1). Nothing when neither is given; null clears it.
 */
export function birthDate(dateOfBirth?: string | null, age?: number | null) {
  const hasAge = age !== undefined && age !== null;
  if (hasAge && dateOfBirth) {
    throw new BadRequestException("Indiquez la date de naissance ou l'âge, pas les deux");
  }
  if (hasAge) return { dateOfBirth: estimatedBirthDate(age), birthDateEstimated: true };
  if (dateOfBirth === null) return { dateOfBirth: null, birthDateEstimated: false };
  if (dateOfBirth) return { dateOfBirth: new Date(dateOfBirth), birthDateEstimated: false };
  return {};
}
