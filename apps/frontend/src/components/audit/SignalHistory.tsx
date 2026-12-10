import { useQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import { useState } from 'react';

import api from '../../lib/api';
import { type SignalHistoryEntry, SIGNAL_RULES, type SignalRule } from '../../lib/audit';
import { apiMessage } from '../../lib/patient-import';
import { formatLongDate, formatTime } from '../../lib/utils';
import { Pagination } from '../shared/Pagination';
import { Section } from '../shared/Section';
import { StatusBadge } from '../shared/StatusBadge';
import { LoadingSpinner } from '../ui/loading-screen';

/** What an entry of the history says was done. */
function what(e: SignalHistoryEntry) {
  if (e.entity === 'session') return { label: 'Sessions coupées', tone: 'warning' as const };
  const rule = SIGNAL_RULES[e.entityId?.split(':')[0] as SignalRule] ?? 'Signal';
  return e.action === 'LOGIN_FAILED'
    ? { label: `${rule} : code refusé`, tone: 'danger' as const }
    : { label: `${rule} : « c’est moi »`, tone: 'neutral' as const };
}

/** Every acknowledgement (accepted or refused code) and every session cut-off of the period. */
export function SignalHistory({ from, to }: { from: string; to: string }) {
  const [page, setPage] = useState(1);
  const { data, error, isLoading } = useQuery({
    queryKey: ['audit-signal-history', from, to, page],
    queryFn: async () =>
      (
        await api.get<{ data: SignalHistoryEntry[]; meta: { totalPages: number } }>('/audit-logs/signals/history', {
          params: { from, to, page },
        })
      ).data,
    staleTime: 5 * 60_000,
    placeholderData: (previous) => previous,
  });
  const rows = data?.data ?? [];

  return (
    <Section icon={History} title="Historique des actions" description="Acquittements et coupures de sessions">
      {isLoading ? (
        <LoadingSpinner />
      ) : !data ? (
        <p role="alert" className="rounded-lg bg-destructive/10 p-4 text-base text-destructive">
          {apiMessage(error) ?? 'L’historique n’a pas pu être chargé. Réessayez.'}
        </p>
      ) : rows.length === 0 ? (
        <p className="text-base text-muted-foreground">Aucune action sur cette période</p>
      ) : (
        <>
          <ul className="divide-y divide-border">
            {rows.map((e) => {
              const { label, tone } = what(e);
              return (
                <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-base">
                  <span className="tabular-nums text-muted-foreground">
                    {formatLongDate(e.createdAt, true)} · {formatTime(e.createdAt)}
                  </span>
                  <StatusBadge status={e.action} label={label} tone={tone} />
                  <span>
                    {e.user.firstName} {e.user.lastName}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {e.deviceLabel}
                    {e.network && <span className="font-mono"> · {e.network}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
          <Pagination page={page} totalPages={data?.meta.totalPages ?? 1} onChange={setPage} />
        </>
      )}
    </Section>
  );
}
