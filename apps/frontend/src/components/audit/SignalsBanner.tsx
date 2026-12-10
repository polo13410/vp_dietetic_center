import { useQuery } from '@tanstack/react-query';
import { ShieldAlert } from 'lucide-react';
import { Link } from 'react-router';

import { useIsRole } from '../../hooks/useAuth';
import api from '../../lib/api';

/** Admins only, above every page: security signals not yet acknowledged. */
export function SignalsBanner() {
  const isAdmin = useIsRole('ADMIN');
  const { data: count } = useQuery({
    // Under ['audit-signals']: the Surveillance tab invalidates that prefix after an acknowledgement
    queryKey: ['audit-signals', 'count'],
    queryFn: async () => (await api.get<number>('/audit-logs/signals/count')).data,
    enabled: isAdmin,
    staleTime: 5 * 60 * 1000,
  });
  if (!isAdmin || !count) return null;
  return (
    <div role="alert" className="mb-6 flex items-center gap-3 rounded-lg bg-destructive/10 p-4 text-base text-destructive">
      <ShieldAlert className="size-5 shrink-0" aria-hidden />
      <p>
        {count === 1 ? '1 signal à vérifier' : `${count} signaux à vérifier`}{' '}
        <Link to="/admin/audit" className="font-medium underline underline-offset-4">
          Voir
        </Link>
      </p>
    </div>
  );
}
