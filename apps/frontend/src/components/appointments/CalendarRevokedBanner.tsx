import { AlertTriangle } from 'lucide-react';
import { Link } from 'react-router';

import { useGoogleCalendar } from '../../hooks/useGoogleCalendar';
import { useAuthStore } from '../../stores/authStore';

/**
 * On the agenda, for a practitioner whose Google Calendar access was withdrawn (lot 17): her
 * appointments no longer reach it until she connects it again.
 */
export function CalendarRevokedBanner() {
  const isPractitioner = useAuthStore((s) => s.user?.role === 'PRATICIENNE');
  const { data } = useGoogleCalendar(isPractitioner);
  if (!isPractitioner || !data?.enabled || !data.revoked) return null;
  return (
    <div role="alert" className="flex gap-3 rounded-lg bg-destructive/10 p-4 text-base text-destructive">
      <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden />
      <p>
        L’accès à votre Google Agenda a été retiré : les rendez-vous n’y sont plus ajoutés.{' '}
        <Link to="/settings" className="font-medium underline underline-offset-4">
          Reconnectez-le dans les Paramètres
        </Link>
        .
      </p>
    </div>
  );
}
