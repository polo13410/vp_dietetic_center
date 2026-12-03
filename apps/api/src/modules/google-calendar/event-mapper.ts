import { AppointmentType } from '@prisma/client';

/**
 * An appointment as a Google Calendar event (lot 17). Only practical details leave the app:
 * when, where, how. Never the note (`reason`), the type of appointment (formula) or anything
 * from the patient's file: the event lives at Google and, once invited, in the patient's inbox.
 */

export const TIME_ZONE = 'Europe/Paris';

/** Google Calendar event colours (Lavande … Tomate in her calendar): `colorId` of an event. */
export const EVENT_COLOR_IDS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'] as const;

export interface EventSource {
  id: string;
  startAt: Date;
  endAt: Date;
  type: AppointmentType;
  invitePatient: boolean;
  patient: { firstName: string; lastName: string; email: string | null };
  practitioner: { firstName: string; lastName: string };
  practice: { name: string; address: string | null; zipCode: string | null; city: string | null; phone: string | null } | null;
}

/** The fields of the Calendar API's Event resource that the app sets. */
export interface CalendarEvent {
  id: string;
  status: 'confirmed';
  summary: string;
  description: string;
  location?: string;
  start: { dateTime: string; timeZone: string };
  end: { dateTime: string; timeZone: string };
  attendees: { email: string; displayName: string }[];
  guestsCanModify: false;
  guestsCanInviteOthers: false;
  guestsCanSeeOtherGuests: false;
  /** Her chosen colour; absent: the colour of her calendar */
  colorId?: string;
  extendedProperties: { private: { appointmentId: string } };
}

const HOW: Record<AppointmentType, string> = {
  IN_PERSON: 'au cabinet',
  VIDEO: 'en visio',
  PHONE: 'par téléphone',
};

/**
 * The event id, chosen by the app so that sending the same appointment twice (a retry after a
 * timeout) can never create two events: Google answers 409 to the second insert. Event ids use
 * base32hex (0-9, a-v), which a uuid without its dashes already is.
 */
export function eventIdFor(appointmentId: string): string {
  return `vp${appointmentId.replace(/-/g, '').toLowerCase()}`;
}

/** The patient receives Google's invitation, update and cancellation e-mails. */
export function invitesPatient(source: Pick<EventSource, 'invitePatient' | 'patient'>): boolean {
  return source.invitePatient && !!source.patient.email;
}

/** The address only: the practice's name is her own label (« cab 1 »), not for the patient. */
export function practiceAddress(practice: EventSource['practice']): string | undefined {
  if (!practice) return undefined;
  const town = [practice.zipCode, practice.city].filter(Boolean).join(' ');
  return [practice.address, town].filter(Boolean).join(', ') || undefined;
}

/** `colorId`: the colour she picked for her appointments (null: her calendar's). */
export function toCalendarEvent(source: EventSource, { colorId }: { colorId?: string | null } = {}): CalendarEvent {
  const practitioner = `${source.practitioner.firstName} ${source.practitioner.lastName}`;
  const patient = `${source.patient.firstName} ${source.patient.lastName}`;
  const invited = invitesPatient(source);
  const location = source.type === AppointmentType.IN_PERSON ? practiceAddress(source.practice) : undefined;

  // The same for her and the invited patient: what it is, with whom, for whom
  const summary = `Consultation - ${practitioner} - ${patient}`;

  const lines = [`Rendez-vous ${HOW[source.type]} avec ${practitioner}.`];
  if (source.practice?.phone) lines.push(`Téléphone du cabinet : ${source.practice.phone}`);
  if (invited) lines.push('Pour déplacer ou annuler ce rendez-vous, contactez le cabinet.');

  return {
    id: eventIdFor(source.id),
    status: 'confirmed',
    summary,
    description: lines.join('\n'),
    ...(location && { location }),
    start: { dateTime: source.startAt.toISOString(), timeZone: TIME_ZONE },
    end: { dateTime: source.endAt.toISOString(), timeZone: TIME_ZONE },
    attendees: invited ? [{ email: source.patient.email as string, displayName: patient }] : [],
    guestsCanModify: false,
    guestsCanInviteOthers: false,
    guestsCanSeeOtherGuests: false,
    ...(colorId && { colorId }),
    extendedProperties: { private: { appointmentId: source.id } },
  };
}
