import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Appointment, AppointmentStatus, AppointmentType, CalendarSyncStatus, Prisma, User, UserRole } from '@prisma/client';

import { AccessUser, PatientAccessService } from '../../common/access/patient-access.service';
import { dateRange, range } from '../../common/table/table-query';
import type { SortDir, TableSortKey } from '../../common/table/table-sort';
import { PrismaService } from '../../prisma/prisma.service';
import { CalendarSyncService } from '../google-calendar/calendar-sync.service';
import { isFirstVisit } from '../me/default-formulas';
import { defaultPractice } from '../me/default-practice';

import { AppointmentQueryDto, AppointmentSearchDto } from './dto/appointment-query.dto';
import { CreateAppointmentDto } from './dto/create-appointment.dto';
import { UpdateAppointmentDto } from './dto/update-appointment.dto';

/** What an appointment is shown with: who, its type and where. */
export const APPOINTMENT_INCLUDE = {
  patient: { select: { id: true, firstName: true, lastName: true } },
  practitioner: { select: { id: true, firstName: true, lastName: true } },
  consultation: { select: { id: true } },
  formula: { select: { id: true, label: true } },
  practice: { select: { id: true, name: true } },
} satisfies Prisma.AppointmentInclude;

type Booking = Pick<Appointment, 'type' | 'formulaId' | 'practiceId' | 'duration'>;

/** What the practitioner's Google Calendar event shows: a change to one of these is sent there. */
type CalendarFields = Pick<
  Appointment,
  'startAt' | 'endAt' | 'type' | 'practiceId' | 'patientId' | 'practitionerId' | 'invitePatient' | 'status'
>;

/**
 * The database order of a sort key of the list (whitelisted by the DTO), then the date and the
 * id so that pages never overlap.
 */
export function appointmentOrder(
  sort: TableSortKey<'appointments'>,
  dir: SortDir,
): Prisma.AppointmentOrderByWithRelationInput[] {
  const then: Prisma.AppointmentOrderByWithRelationInput[] = [{ startAt: 'asc' }, { id: 'asc' }];
  switch (sort) {
    case 'patient':
      return [{ patient: { lastName: dir } }, { patient: { firstName: dir } }, ...then];
    case 'formula':
      return [{ formula: { label: dir } }, ...then];
    case 'type':
      return [{ type: dir }, ...then];
    case 'duration':
      return [{ duration: dir }, ...then];
    case 'status':
      return [{ status: dir }, ...then];
    default:
      return [{ startAt: dir }, { id: 'asc' }];
  }
}

const NO_EMAIL ="Ajoutez l'e-mail du patient pour lui envoyer l'invitation.";

function changesCalendar(before: CalendarFields, after: CalendarFields): boolean {
  const cancelled = (a: CalendarFields) => a.status === AppointmentStatus.CANCELLED;
  return (
    before.startAt?.getTime() !== after.startAt?.getTime() ||
    before.endAt?.getTime() !== after.endAt?.getTime() ||
    before.type !== after.type ||
    before.practiceId !== after.practiceId ||
    before.patientId !== after.patientId ||
    before.practitionerId !== after.practitionerId ||
    before.invitePatient !== after.invitePatient ||
    cancelled(before) !== cancelled(after)
  );
}

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: PatientAccessService,
    private readonly calendar: CalendarSyncService,
  ) {}

  /** A page of appointments, sorted by a column of the list and filtered by its columns. */
  async findAll(user: User, query: AppointmentSearchDto | AppointmentQueryDto) {
    const { page = 1, limit = 20, patientId, status, from, to, sort = 'startAt', dir = 'asc' } = query;
    const { statuses, types, formulas, durationMin, durationMax } = query;
    const patient = 'patient' in query ? query.patient : undefined;
    const skip = (page - 1) * limit;

    const and: Prisma.AppointmentWhereInput[] = [];
    // Each word of the patient filter is in the first or the last name
    for (const word of (patient ?? '').split(/\s+/).filter(Boolean)) {
      and.push({
        patient: {
          OR: [
            { firstName: { contains: word, mode: 'insensitive' } },
            { lastName: { contains: word, mode: 'insensitive' } },
          ],
        },
      });
    }
    if (formulas?.length) and.push({ formula: { label: { in: formulas } } });
    if (statuses?.length) and.push({ status: { in: statuses } });
    if (types?.length) and.push({ type: { in: types } });
    const duration = range(durationMin, durationMax);
    if (duration) and.push({ duration });

    const where: Prisma.AppointmentWhereInput = {
      ...this.access.appointmentScope(user),
      ...(patientId ? { patientId } : {}),
      ...(status ? { status } : {}),
      ...(from || to ? { startAt: dateRange(from, to)! } : {}),
      ...(and.length ? { AND: and } : {}),
    };

    const [total, data] = await Promise.all([
      this.prisma.appointment.count({ where }),
      this.prisma.appointment.findMany({
        where,
        include: APPOINTMENT_INCLUDE,
        orderBy: appointmentOrder(sort, dir),
        skip,
        take: limit,
      }),
    ]);

    return {
      data: data.map((appt) => this.redact(appt, user)),
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  /** The labels of the formulas her appointments have, to filter the list by them. */
  async formulaLabels(user: User): Promise<string[]> {
    const formulas = await this.prisma.formula.findMany({
      where: { appointments: { some: this.access.appointmentScope(user) } },
      select: { label: true },
      distinct: ['label'],
      orderBy: { label: 'asc' },
    });
    return formulas.map((f) => f.label);
  }

  async findOne(id: string, user: User) {
    const appt = await this.prisma.appointment.findUnique({
      where: { id },
      include: APPOINTMENT_INCLUDE,
    });
    if (!appt) throw new NotFoundException('Rendez-vous introuvable');
    this.access.assertCanManageAppointment(user, appt.practitionerId);
    return this.redact(appt, user);
  }

  /**
   * What an appointment can be booked with: the offered formulas (types of appointment, with
   * their duration) and active practices of the patient's practitioner, or of the signed-in
   * practitioner when no patient is chosen yet. With a patient, also whether the appointment
   * goes to the practitioner's Google Calendar and the patient's e-mail, for the invitation.
   */
  async options(user: AccessUser, patientId?: string) {
    let practitionerId: string | null = null;
    if (patientId) ({ practitionerId } = await this.access.assertPatient(user, patientId, 'record'));
    else if (user.role === UserRole.PRATICIENNE) practitionerId = user.id;
    if (!practitionerId) return { formulas: [], practices: [] };

    const [formulas, practices, firstVisit, calendar, patient] = await Promise.all([
      this.prisma.formula.findMany({
        where: { practitionerId, archivedAt: null },
        orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
        select: { id: true, label: true, priceCents: true, durationMinutes: true, firstAppointment: true },
      }),
      this.prisma.practice.findMany({
        where: { practitionerId, archivedAt: null },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
        select: { id: true, name: true, address: true, zipCode: true, city: true, isDefault: true },
      }),
      patientId ? isFirstVisit(this.prisma, practitionerId, patientId) : null,
      patientId ? this.calendar.bookingSettings(practitionerId) : null,
      patientId ? this.prisma.patient.findUnique({ where: { id: patientId }, select: { email: true } }) : null,
    ]);
    return {
      formulas,
      practices,
      ...(patientId && {
        suggestedFormulaId: formulas.find((f) => f.firstAppointment === firstVisit)?.id ?? null,
        calendar: calendar && { inviteByDefault: calendar.inviteByDefault, patientEmail: patient?.email ?? null },
      }),
    };
  }

  async create(dto: CreateAppointmentDto, user: User) {
    // The appointment belongs to the patient's practitioner, even when an assistant books it
    const { practitionerId } = await this.access.assertPatient(user, dto.patientId, 'record');
    const booking = await this.booking(practitionerId, dto);
    if (dto.invitePatient) await this.assertPatientEmail(dto.patientId);
    const toGoogle = await this.calendar.appliesTo(practitionerId);
    const startAt = new Date(dto.startAt);
    const appointment = await this.prisma.appointment.create({
      data: {
        patientId: dto.patientId,
        practitionerId,
        startAt,
        endAt: endOf(startAt, booking.duration),
        ...booking,
        reason: dto.reason ?? null,
        ...(dto.invitePatient && { invitePatient: true }),
        ...(toGoogle && { calendarSyncStatus: CalendarSyncStatus.PENDING }),
      },
      include: APPOINTMENT_INCLUDE,
    });
    return toGoogle ? this.sendToCalendar(appointment) : appointment;
  }

  async update(id: string, dto: UpdateAppointmentDto, user: User) {
    const appt = await this.prisma.appointment.findUnique({ where: { id } });
    if (!appt) throw new NotFoundException('Rendez-vous introuvable');
    this.access.assertCanManageAppointment(user, appt.practitionerId);
    // Moving the appointment to another patient also moves it to that patient's practitioner
    let practitionerId = appt.practitionerId;
    if (dto.patientId && dto.patientId !== appt.patientId) {
      ({ practitionerId } = await this.access.assertPatient(user, dto.patientId, 'record'));
    }
    // Another practitioner: her types and practices, not the previous one's
    const current = practitionerId === appt.practitionerId ? appt : { ...appt, formulaId: null, practiceId: null };
    const booking = await this.booking(practitionerId, dto, current);
    const startAt = dto.startAt ? new Date(dto.startAt) : appt.startAt;

    const next: CalendarFields = {
      startAt,
      endAt: endOf(startAt, booking.duration),
      type: booking.type,
      practiceId: booking.practiceId,
      patientId: dto.patientId ?? appt.patientId,
      practitionerId,
      invitePatient: dto.invitePatient ?? appt.invitePatient,
      status: dto.status ?? appt.status,
    };
    // Asked for now, or kept while the appointment goes to a patient who may have no e-mail
    if (next.invitePatient && (dto.invitePatient || next.patientId !== appt.patientId)) {
      await this.assertPatientEmail(next.patientId);
    }
    const toGoogle =
      changesCalendar(appt, next) && (await this.calendar.appliesTo(practitionerId, appt.googleEventId));

    const { formulaId: _f, practiceId: _p, duration: _d, type: _t, startAt: _s, ...rest } = dto;
    const updated = await this.prisma.appointment.update({
      where: { id },
      data: {
        ...rest,
        ...booking,
        practitionerId,
        startAt,
        endAt: next.endAt,
        ...(toGoogle && { calendarSyncStatus: CalendarSyncStatus.PENDING, calendarSyncAttempts: 0 }),
      },
      include: APPOINTMENT_INCLUDE,
    });
    return toGoogle ? this.sendToCalendar(updated) : updated;
  }

  async remove(id: string, user: User) {
    const appt = await this.prisma.appointment.findUnique({ where: { id } });
    if (!appt) throw new NotFoundException('Rendez-vous introuvable');
    this.access.assertCanManageAppointment(user, appt.practitionerId);
    // Out of her Google Calendar too: Google tells the patient it is cancelled
    const toGoogle =
      appt.status !== AppointmentStatus.CANCELLED &&
      (await this.calendar.appliesTo(appt.practitionerId, appt.googleEventId));
    const cancelled = await this.prisma.appointment.update({
      where: { id },
      data: {
        status: AppointmentStatus.CANCELLED,
        ...(toGoogle && { calendarSyncStatus: CalendarSyncStatus.PENDING, calendarSyncAttempts: 0 }),
      },
    });
    return toGoogle ? this.sendToCalendar(cancelled) : cancelled;
  }

  /**
   * « Renvoyer vers Google Agenda » on an appointment Google did not take: tried again now, with
   * the e-mails to the patient as when it was saved. Nothing runs in the background to do it.
   */
  async resendToCalendar(id: string, user: User) {
    const appt = await this.prisma.appointment.findUnique({
      where: { id },
      select: { id: true, patientId: true, practitionerId: true, calendarSyncStatus: true },
    });
    if (!appt) throw new NotFoundException('Rendez-vous introuvable');
    this.access.assertCanManageAppointment(user, appt.practitionerId);
    const resendable: CalendarSyncStatus[] = [CalendarSyncStatus.PENDING, CalendarSyncStatus.FAILED];
    if (!resendable.includes(appt.calendarSyncStatus)) {
      throw new BadRequestException('Ce rendez-vous n’a rien à renvoyer vers Google Agenda.');
    }
    const calendarSyncStatus = await this.calendar.syncNow(id);
    return { id, patientId: appt.patientId, calendarSyncStatus };
  }

  /** Tries Google right away; the appointment is saved whatever Google answers. */
  private async sendToCalendar<T extends { id: string }>(appointment: T) {
    const calendarSyncStatus = await this.calendar.syncNow(appointment.id);
    return { ...appointment, calendarSyncStatus };
  }

  private async assertPatientEmail(patientId: string) {
    const patient = await this.prisma.patient.findUnique({ where: { id: patientId }, select: { email: true } });
    if (!patient?.email) throw new BadRequestException(NO_EMAIL);
  }

  /**
   * Type, duration and place of an appointment, from what was sent and what it was (`current`):
   * - the type is one of her formulas; choosing one gives its duration unless one is sent;
   * - in person, it takes place in one of her active practices, her default one unless said
   *   otherwise; by video or phone, in none.
   * A formula or practice she no longer offers is refused, unless the appointment already had it.
   */
  private async booking(
    practitionerId: string,
    dto: Partial<Booking> & { duration?: number },
    current?: Booking,
  ): Promise<Booking> {
    const type = dto.type ?? current?.type ?? AppointmentType.IN_PERSON;

    let formulaId = current?.formulaId ?? null;
    let duration = dto.duration ?? current?.duration;
    if (dto.formulaId !== undefined && dto.formulaId !== formulaId) {
      formulaId = dto.formulaId;
      if (formulaId) {
        const formula = await this.prisma.formula.findUnique({ where: { id: formulaId } });
        if (!formula || formula.practitionerId !== practitionerId) {
          throw new BadRequestException('Type de rendez-vous introuvable');
        }
        if (formula.archivedAt) throw new BadRequestException("Ce type de rendez-vous n'est plus proposé");
        duration = dto.duration ?? formula.durationMinutes;
      }
    }
    if (!duration) throw new BadRequestException('Indiquez la durée en minutes.');

    let practiceId: string | null = null;
    if (type === AppointmentType.IN_PERSON) {
      const asked = dto.practiceId === undefined ? (current?.practiceId ?? null) : dto.practiceId;
      if (asked && asked !== current?.practiceId) {
        const practice = await this.prisma.practice.findUnique({ where: { id: asked } });
        if (!practice || practice.practitionerId !== practitionerId) {
          throw new BadRequestException('Cabinet introuvable');
        }
        if (practice.archivedAt) throw new BadRequestException("Ce cabinet n'est plus proposé");
      }
      practiceId = asked ?? (await defaultPractice(this.prisma, practitionerId))?.id ?? null;
    }
    return { type, formulaId, practiceId, duration };
  }

  /** Drops the link to the session record for scheduling-only users (assistants). */
  private redact<T extends { practitionerId: string }>(appt: T, user: AccessUser) {
    if (this.access.canAccess(user, appt.practitionerId, 'full')) return appt;
    const visible: Record<string, unknown> = { ...appt };
    delete visible.consultation;
    return visible as Omit<T, 'consultation'>;
  }
}

const endOf = (startAt: Date, minutes: number) => new Date(startAt.getTime() + minutes * 60 * 1000);
