import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { AppointmentStatus, CalendarSyncStatus, Prisma } from '@prisma/client';
import type { OAuth2Client } from 'google-auth-library';

import { PrismaService } from '../../prisma/prisma.service';

import { CalendarConnectionService } from './connection.service';
import { toCalendarEvent } from './event-mapper';

const API = 'https://www.googleapis.com/calendar/v3/calendars';
/** Tries before giving up (the retry job spaces them out, see `retryDelayMinutes`). */
export const MAX_ATTEMPTS = 8;
/** How long an appointment request waits for Google before answering anyway. */
const REQUEST_TIMEOUT_MS = 5000;
/** Appointments sent per run of the retry job, and the time it may take. */
const RETRY_BATCH = 20;
/** Adding her upcoming appointments stops after this; the retry job does the rest. */
const BACKFILL_BUDGET_MS = 60_000;

/**
 * Minutes to wait after a try before the next one: 1, 2, 4… up to 6 hours. Even the first try
 * waits a minute, so the job never races an appointment request still talking to Google.
 */
export function retryDelayMinutes(attempts: number): number {
  return Math.min(2 ** attempts, 360);
}

const SOURCE_INCLUDE = {
  patient: { select: { firstName: true, lastName: true, email: true } },
  practitioner: { select: { firstName: true, lastName: true } },
  practice: { select: { name: true, address: true, zipCode: true, city: true, phone: true } },
} satisfies Prisma.AppointmentInclude;

export interface SyncOptions {
  /** No e-mail to the patient (adding her existing appointments when she connects) */
  silent?: boolean;
}

type Calendar = { client: OAuth2Client; calendarId: string };

/** Status code of a failed Google call (gaxios error), if it has one. */
function statusOf(error: unknown): number | undefined {
  const e = error as { status?: number; response?: { status?: number } };
  return e?.response?.status ?? e?.status;
}

/** The refresh token no longer works: she withdrew the access, or changed her password. */
function isRevoked(error: unknown): boolean {
  const e = error as { message?: string; response?: { data?: { error?: string } } };
  return e?.response?.data?.error === 'invalid_grant' || !!e?.message?.includes('invalid_grant');
}

const gone = (error: unknown) => [404, 410].includes(statusOf(error) ?? 0);

/**
 * Pushes appointments to the practitioner's Google Calendar (lot 17, one way: the app stays the
 * source of truth). `sync` reads the appointment as it is now and does what it takes (create,
 * update, delete, move to another practitioner's calendar), so calling it twice is harmless.
 */
@Injectable()
export class CalendarSyncService {
  private readonly logger = new Logger(CalendarSyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly connections: CalendarConnectionService,
  ) {}

  /**
   * Whether a change to this appointment has to reach Google: its practitioner has connected her
   * calendar, or it already has an event (in her calendar or another one).
   */
  async appliesTo(practitionerId: string, googleEventId?: string | null): Promise<boolean> {
    return !!googleEventId || (await this.connections.isConnected(practitionerId));
  }

  /** What the booking form needs to offer the invitation (see CalendarConnectionService). */
  bookingSettings(practitionerId: string) {
    return this.connections.bookingSettings(practitionerId);
  }

  /**
   * In an appointment request: tries once, for a few seconds at most, and never fails. Whatever
   * did not go through stays PENDING for the retry job.
   */
  async syncNow(appointmentId: string): Promise<CalendarSyncStatus> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<CalendarSyncStatus>((resolve) => {
      timer = setTimeout(() => resolve(CalendarSyncStatus.PENDING), REQUEST_TIMEOUT_MS);
    });
    try {
      return await Promise.race([this.sync(appointmentId), timeout]);
    } catch (error) {
      // Never the error itself: a Google error carries the request, with its access token
      this.logger.error(`Google Calendar sync of appointment ${appointmentId} failed (${statusOf(error) ?? 'no status'})`);
      return CalendarSyncStatus.PENDING;
    } finally {
      clearTimeout(timer);
    }
  }

  async sync(appointmentId: string, options: SyncOptions = {}): Promise<CalendarSyncStatus> {
    const appt = await this.prisma.appointment.findUnique({ where: { id: appointmentId }, include: SOURCE_INCLUDE });
    if (!appt) return CalendarSyncStatus.NONE;
    const sendUpdates = options.silent ? 'none' : 'all';
    const owner = appt.practitionerId;

    try {
      // Moved to another practitioner: out of the previous one's calendar first
      let eventId = appt.googleEventId;
      if (eventId && appt.googleEventOwnerId && appt.googleEventOwnerId !== owner) {
        const previousOwner = appt.googleEventOwnerId;
        const previous = await this.connections.authorizedClient(previousOwner);
        if (previous && previous !== 'revoked') {
          const holding = { ...previous, calendarId: appt.googleCalendarId ?? previous.calendarId };
          await this.deleteEvent(holding, eventId, sendUpdates).catch(async (error) => {
            // Her access is gone: the event stays in her calendar, the appointment moves on
            if (!isRevoked(error)) throw error;
            await this.connections.markRevoked(previousOwner);
          });
        }
        eventId = null;
      }

      const calendar = await this.connections.authorizedClient(owner);
      if (calendar === null) return this.save(appointmentId, CalendarSyncStatus.NONE, { eventId, eventOwner: owner });
      if (calendar === 'revoked') {
        return this.save(appointmentId, CalendarSyncStatus.FAILED, {
          eventId,
          eventOwner: owner,
          error: 'Accès à Google Agenda retiré',
        });
      }
      // The calendar her event is in: another one than she now uses if she changed it since
      const holding = eventId && appt.googleCalendarId ? appt.googleCalendarId : calendar.calendarId;

      if (appt.status === AppointmentStatus.CANCELLED) {
        if (eventId) await this.deleteEvent({ ...calendar, calendarId: holding }, eventId, sendUpdates);
        return this.save(appointmentId, CalendarSyncStatus.SYNCED, { eventId: null, eventOwner: null });
      }

      // She picked another calendar: the event moves there, keeping its guests, without e-mails
      if (eventId && holding !== calendar.calendarId) {
        const moved = await this.moveEvent(calendar.client, eventId, holding, calendar.calendarId);
        if (!moved) eventId = null;
      }

      const event = toCalendarEvent(appt);
      const id = await this.upsertEvent(calendar, event, sendUpdates, !!eventId);
      return this.save(appointmentId, CalendarSyncStatus.SYNCED, {
        eventId: id,
        eventOwner: owner,
        calendarId: calendar.calendarId,
      });
    } catch (error) {
      if (isRevoked(error)) {
        await this.connections.markRevoked(owner);
        return this.save(appointmentId, CalendarSyncStatus.FAILED, { error: 'Accès à Google Agenda retiré' });
      }
      const attempts = appt.calendarSyncAttempts + 1;
      const status = attempts >= MAX_ATTEMPTS ? CalendarSyncStatus.FAILED : CalendarSyncStatus.PENDING;
      this.logger.warn(
        `Google Calendar sync of appointment ${appointmentId}: try ${attempts} failed (${statusOf(error) ?? 'unreachable'})`,
      );
      await this.prisma.appointment.update({
        where: { id: appointmentId },
        data: {
          calendarSyncStatus: status,
          calendarSyncAttempts: attempts,
          calendarSyncError: `Google : ${statusOf(error) ?? 'injoignable'}`,
        },
      });
      return status;
    }
  }

  /** The retry job: the pending appointments whose wait is over, oldest first. */
  async retryPending(now = new Date()): Promise<{ sent: number; pending: number; failed: number }> {
    const pending = await this.prisma.appointment.findMany({
      where: { calendarSyncStatus: CalendarSyncStatus.PENDING },
      orderBy: { updatedAt: 'asc' },
      select: { id: true, updatedAt: true, calendarSyncAttempts: true },
      take: RETRY_BATCH * 5,
    });
    const due = pending
      .filter((a) => a.updatedAt.getTime() + retryDelayMinutes(a.calendarSyncAttempts) * 60_000 <= now.getTime())
      .slice(0, RETRY_BATCH);

    const result = { sent: 0, pending: 0, failed: 0 };
    for (const { id } of due) {
      const status = await this.sync(id).catch(() => CalendarSyncStatus.PENDING);
      if (status === CalendarSyncStatus.FAILED) result.failed++;
      else if (status === CalendarSyncStatus.PENDING) result.pending++;
      else result.sent++;
    }
    return result;
  }

  /**
   * Once she connects her calendar: her upcoming appointments go there too, without any e-mail
   * to the patients (they were booked before, and are not invited).
   */
  async backfill(practitionerId: string, now = new Date()): Promise<{ added: number; pending: number }> {
    const where = {
      practitionerId,
      startAt: { gte: now },
      status: { not: AppointmentStatus.CANCELLED },
      googleEventId: null,
    } satisfies Prisma.AppointmentWhereInput;
    const calendar = await this.connections.authorizedClient(practitionerId);
    if (!calendar || calendar === 'revoked') throw new BadRequestException("Connectez d'abord votre Google Agenda.");
    const upcoming = await this.prisma.appointment.findMany({ where, select: { id: true }, orderBy: { startAt: 'asc' } });
    if (!upcoming.length) return { added: 0, pending: 0 };

    // Pending first: whatever is not sent within the budget is the retry job's
    await this.prisma.appointment.updateMany({
      where: { id: { in: upcoming.map((a) => a.id) } },
      data: { calendarSyncStatus: CalendarSyncStatus.PENDING, calendarSyncAttempts: 0 },
    });

    const deadline = Date.now() + BACKFILL_BUDGET_MS;
    let added = 0;
    for (const { id } of upcoming) {
      if (Date.now() > deadline) break;
      const status = await this.sync(id, { silent: true }).catch(() => CalendarSyncStatus.PENDING);
      if (status === CalendarSyncStatus.SYNCED) added++;
      // Access withdrawn or not connected: no use trying the others now
      if (status === CalendarSyncStatus.FAILED || status === CalendarSyncStatus.NONE) break;
    }
    return { added, pending: upcoming.length - added };
  }

  /**
   * Updates the event, or creates it. With the app's own event id an insert after a lost answer
   * gets 409 (already there, maybe cancelled), and is then an update that also restores it.
   */
  private async upsertEvent(
    calendar: Calendar,
    event: ReturnType<typeof toCalendarEvent>,
    sendUpdates: string,
    exists: boolean,
  ): Promise<string> {
    const events = `${API}/${encodeURIComponent(calendar.calendarId)}/events`;
    const patch = () =>
      calendar.client.request({ url: `${events}/${event.id}`, method: 'PATCH', params: { sendUpdates }, data: event });

    if (exists) {
      try {
        await patch();
        return event.id;
      } catch (error) {
        if (!gone(error)) throw error;
      }
    }
    try {
      await calendar.client.request({ url: events, method: 'POST', params: { sendUpdates }, data: event });
    } catch (error) {
      if (statusOf(error) !== 409) throw error;
      await patch();
    }
    return event.id;
  }

  /** False when the event is no longer in the old calendar (deleted by hand): it is created again. */
  private async moveEvent(client: OAuth2Client, eventId: string, from: string, to: string): Promise<boolean> {
    try {
      await client.request({
        url: `${API}/${encodeURIComponent(from)}/events/${eventId}/move`,
        method: 'POST',
        params: { destination: to, sendUpdates: 'none' },
      });
      return true;
    } catch (error) {
      if (gone(error)) return false;
      throw error;
    }
  }

  /** Already deleted (by hand in Google, or by an earlier try) is fine. */
  private async deleteEvent(calendar: Calendar, eventId: string, sendUpdates: string) {
    const url = `${API}/${encodeURIComponent(calendar.calendarId)}/events/${eventId}`;
    try {
      await calendar.client.request({ url, method: 'DELETE', params: { sendUpdates } });
    } catch (error) {
      if (!gone(error)) throw error;
    }
  }

  private async save(
    appointmentId: string,
    status: CalendarSyncStatus,
    {
      eventId,
      eventOwner,
      calendarId,
      error,
    }: { eventId?: string | null; eventOwner?: string | null; calendarId?: string; error?: string } = {},
  ): Promise<CalendarSyncStatus> {
    await this.prisma.appointment.update({
      where: { id: appointmentId },
      data: {
        calendarSyncStatus: status,
        calendarSyncError: error ?? null,
        ...(eventId !== undefined && { googleEventId: eventId }),
        ...(eventOwner !== undefined && { googleEventOwnerId: eventId === null ? null : eventOwner }),
        // No event, no calendar; otherwise the one it was just written to
        ...(eventId === null && { googleCalendarId: null }),
        ...(calendarId !== undefined && eventId && { googleCalendarId: calendarId }),
        ...(status === CalendarSyncStatus.SYNCED && { calendarSyncAttempts: 0, calendarSyncedAt: new Date() }),
      },
    });
    return status;
  }
}
