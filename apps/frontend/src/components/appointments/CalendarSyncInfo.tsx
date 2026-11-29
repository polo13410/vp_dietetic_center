import type { CalendarSyncStatus } from '@vp/types';
import { AlertTriangle, CalendarCheck, Clock } from 'lucide-react';
import { Link } from 'react-router';

import { cn } from '../../lib/utils';

interface SyncedAppointment {
  status: string;
  invitePatient?: boolean;
  calendarSyncStatus?: CalendarSyncStatus;
}

/**
 * Where an appointment stands with the practitioner's Google Calendar (lot 17), in words.
 * Null when it does not go there (calendar not connected).
 */
export function calendarSyncLabel({ status, invitePatient, calendarSyncStatus }: SyncedAppointment) {
  switch (calendarSyncStatus) {
    case 'SYNCED':
      if (status === 'CANCELLED') return invitePatient ? 'Retiré de l’agenda, patient prévenu' : 'Retiré de l’agenda';
      return invitePatient ? 'Dans l’agenda, invitation envoyée au patient' : 'Dans l’agenda';
    case 'PENDING':
      return 'Envoi en cours, il sera fait dans quelques minutes';
    case 'FAILED':
      return 'Pas envoyé : vérifiez la connexion dans les Paramètres';
    default:
      return null;
  }
}

const ICONS = { SYNCED: CalendarCheck, PENDING: Clock, FAILED: AlertTriangle } as const;

export function CalendarSyncInfo({ appointment }: { appointment: SyncedAppointment }) {
  const label = calendarSyncLabel(appointment);
  const status = appointment.calendarSyncStatus;
  if (!label || !status || status === 'NONE') return null;
  const Icon = ICONS[status];
  return (
    <span className={cn('flex items-start gap-2', status === 'FAILED' && 'text-destructive')}>
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      {status === 'FAILED' ? (
        <Link to="/settings" className="underline-offset-4 hover:underline">
          {label}
        </Link>
      ) : (
        label
      )}
    </span>
  );
}
