import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';

import { AccessUser, PatientAccessService } from '../../common/access/patient-access.service';
import { PrismaService } from '../../prisma/prisma.service';
import { StorageService } from '../documents/storage.service';
import { CalendarSyncService } from '../google-calendar/calendar-sync.service';

/** Tries of each clean-up outside the database (files, calendar events). */
const CLEANUP_ATTEMPTS = 3;

/**
 * « Prénom Nom » as typed to confirm: case, accents and spaces do not matter
 * (« marie-helene  DUPONT » is Marie-Hélène Dupont).
 */
export function normalizeName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** A status code to log, never the error's message (it may hold a path or a token). */
function statusOf(error: unknown): number | string {
  const e = error as { code?: unknown; response?: { status?: unknown } } | null;
  const status = e?.response?.status ?? e?.code;
  return typeof status === 'number' ? status : 'no status';
}

interface CalendarEventRef {
  ownerId: string;
  calendarId: string | null;
  eventId: string;
}

/**
 * Permanent deletion of an archived patient (« Supprimer définitivement »): her file, sessions,
 * measurements, appointments, documents and tasks, their files and her calendar events. Only her
 * issued invoices stay (kept 10 years by law): they hold their own copy of her identity, and lose
 * their link to her and her sessions. The audit trail keeps its rows (ids only).
 */
@Injectable()
export class PatientPurgeService {
  private readonly logger = new Logger(PatientPurgeService.name);
  /** Wait before trying a clean-up again (doubled each time); 0 in the tests. */
  retryDelayMs = 500;

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: PatientAccessService,
    private readonly storage: StorageService,
    private readonly calendar: CalendarSyncService,
  ) {}

  async purge(id: string, confirmName: string, user: AccessUser): Promise<{ id: string; cleanupPending: boolean }> {
    const patient = await this.prisma.patient.findUnique({
      where: { id, deletedAt: null },
      select: { id: true, practitionerId: true, firstName: true, lastName: true, archivedAt: true },
    });
    if (!patient) throw new NotFoundException('Patient introuvable');
    this.access.assertOwner(user, patient.practitionerId, 'full');
    if (!patient.archivedAt) {
      throw new BadRequestException('Archivez d’abord ce patient avant de le supprimer définitivement.');
    }
    if (normalizeName(confirmName) !== normalizeName(`${patient.firstName} ${patient.lastName}`)) {
      throw new BadRequestException('Le nom saisi ne correspond pas au nom du patient.');
    }

    const { events, files } = await this.prisma.$transaction(
      async (tx) => {
        const appointments = await tx.appointment.findMany({
          where: { patientId: id },
          select: { practitionerId: true, googleEventId: true, googleEventOwnerId: true, googleCalendarId: true },
        });
        const documents = await tx.document.findMany({ where: { patientId: id }, select: { gcsPath: true } });

        // Tasks may name her or describe her situation: they go too
        await tx.task.deleteMany({ where: { OR: [{ patientId: id }, { appointment: { patientId: id } }] } });
        // Her invoices and payer invoice lines keep their copy, their session link becomes NULL
        await tx.consultation.deleteMany({ where: { patientId: id } });
        await tx.document.deleteMany({ where: { patientId: id } });
        await tx.appointment.deleteMany({ where: { patientId: id } });
        // Measurements, medical file, life events, GP reports, consents and coverages follow
        // (ON DELETE CASCADE); invoices keep their copy, their patient link becomes NULL
        await tx.patient.delete({ where: { id, archivedAt: { not: null } } });

        return {
          events: appointments
            .filter((a) => a.googleEventId)
            .map(
              (a): CalendarEventRef => ({
                ownerId: a.googleEventOwnerId ?? a.practitionerId,
                calendarId: a.googleCalendarId,
                eventId: a.googleEventId!,
              }),
            ),
          files: documents.map((d) => d.gcsPath),
        };
      },
      { timeout: 30_000 },
    );

    const failures = (await this.deleteFiles(id, files)) + (await this.deleteEvents(events));
    if (failures > 0) {
      // Ids and counts only: never a name, a file name or Google's error (it holds a token)
      this.logger.warn(`Purge of patient ${id}: ${failures} clean-up step(s) left to do`);
    }
    return { id, cleanupPending: failures > 0 };
  }

  /** Her folder in the storage, and any file of hers stored elsewhere. Failed steps. */
  private async deleteFiles(patientId: string, files: string[]): Promise<number> {
    const folder = `patients/${patientId}/`;
    const elsewhere = files.filter((f) => !f.startsWith(folder));
    let failures = 0;
    if (!(await this.retry(() => this.storage.deletePrefix(folder)))) failures++;
    if (elsewhere.length && !(await this.retry(() => this.storage.deleteFiles(elsewhere)))) failures++;
    return failures;
  }

  /** Her events, from each practitioner's calendar. Events left behind. */
  private async deleteEvents(events: CalendarEventRef[]): Promise<number> {
    let failures = 0;
    for (const event of events) {
      if (!(await this.retry(() => this.calendar.deleteEventSilently(event)))) failures++;
    }
    return failures;
  }

  /**
   * True once the step went through, false when it gave up (a step answering false is not tried
   * again: nothing more can be done now).
   */
  private async retry(step: () => Promise<unknown>): Promise<boolean> {
    for (let attempt = 1; attempt <= CLEANUP_ATTEMPTS; attempt++) {
      try {
        return (await step()) !== false;
      } catch (error) {
        this.logger.warn(`Purge clean-up: try ${attempt} failed (${statusOf(error)})`);
        if (attempt < CLEANUP_ATTEMPTS && this.retryDelayMs > 0) {
          await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs * 2 ** (attempt - 1)));
        }
      }
    }
    return false;
  }
}
