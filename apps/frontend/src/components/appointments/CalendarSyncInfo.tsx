import type { CalendarSyncStatus } from '@vp/types';
import { AlertTriangle, CalendarCheck, Clock, RefreshCw } from 'lucide-react';
import { Link } from 'react-router';

import { useResendToGoogleCalendar } from '../../hooks/useGoogleCalendar';
import { apiErrorMessage } from '../../hooks/useMe';
import { cn } from '../../lib/utils';
import { Button } from '../ui/button';
import { toast } from '../ui/toaster';

interface SyncedAppointment {
  id?: string;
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
      return 'Pas encore dans l’agenda : Google n’a pas répondu';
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
    <span className="flex flex-col items-start gap-2">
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
      {status === 'PENDING' && appointment.id && <ResendButton appointmentId={appointment.id} />}
    </span>
  );
}

/** Nothing sends it again in the background: she does, once Google answers again. */
function ResendButton({ appointmentId }: { appointmentId: string }) {
  const resend = useResendToGoogleCalendar(appointmentId);
  const onResend = () =>
    resend.mutate(undefined, {
      onSuccess: ({ calendarSyncStatus }) =>
        toast(
          calendarSyncStatus === 'SYNCED'
            ? { title: 'Envoyé à Google Agenda' }
            : calendarSyncStatus === 'FAILED'
              ? { title: 'L’accès à Google Agenda a été retiré : reconnectez-le dans les Paramètres.', variant: 'destructive' }
              : { title: 'Google n’a toujours pas répondu. Réessayez dans un moment.', variant: 'destructive' },
        ),
      onError: (error) =>
        toast({ title: apiErrorMessage(error, 'Le rendez-vous n’a pas été renvoyé. Réessayez.'), variant: 'destructive' }),
    });
  return (
    <Button variant="outline" size="sm" onClick={onResend} disabled={resend.isPending}>
      <RefreshCw aria-hidden />
      {resend.isPending ? 'Envoi…' : 'Renvoyer vers Google Agenda'}
    </Button>
  );
}
