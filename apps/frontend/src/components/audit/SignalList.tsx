import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useState } from 'react';

import api from '../../lib/api';
import { parisDay, type SecuritySignal, type SignalLevel } from '../../lib/audit';
import { apiMessage } from '../../lib/patient-import';
import { formatLongDate, formatTime } from '../../lib/utils';
import { useAuthStore } from '../../stores/authStore';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { Section } from '../shared/Section';
import { StatusBadge } from '../shared/StatusBadge';
import { Button } from '../ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '../ui/collapsible';
import { LoadingSpinner } from '../ui/loading-screen';
import { toast } from '../ui/toaster';

import { AckDialog } from './AckDialog';
import type { OpenJournal } from './AuditSurveillance';
import { signalText } from './signal-text';

const LEVELS: Record<SignalLevel, { label: string; tone: 'danger' | 'warning' | 'neutral' }> = {
  high: { label: 'Urgent', tone: 'danger' },
  review: { label: 'À vérifier', tone: 'warning' },
  info: { label: 'Info', tone: 'neutral' },
};

/** The signals of the last 7 days: urgent and to check first, then infos and acknowledged ones folded. */
export function SignalList({ openJournal }: { openJournal: OpenJournal }) {
  const { data: signals, error, isLoading } = useQuery({
    queryKey: ['audit-signals'],
    queryFn: async () => (await api.get<SecuritySignal[]>('/audit-logs/signals')).data,
    staleTime: 5 * 60_000,
  });
  const open = (signals ?? []).filter((s) => !s.acknowledged && s.level !== 'info');
  const folded = (signals ?? []).filter((s) => s.acknowledged || s.level === 'info');

  return (
    <Section
      icon={open.length ? ShieldAlert : ShieldCheck}
      title={open.length ? `Signaux à vérifier (${open.length})` : 'Signaux'}
      description="Les 7 derniers jours, comparés aux habitudes de chaque utilisateur"
    >
      {isLoading ? (
        <LoadingSpinner />
      ) : !signals ? (
        // Never « rien à vérifier » when the signals could not be read
        <p role="alert" className="rounded-lg bg-destructive/10 p-4 text-base text-destructive">
          {apiMessage(error) ?? 'Les signaux n’ont pas pu être chargés. Réessayez.'}
        </p>
      ) : (
        <div className="space-y-3">
          {open.length === 0 && <p className="text-base text-muted-foreground">Rien à vérifier : aucun accès inhabituel.</p>}
          <ul className="space-y-3">
            {open.map((s) => (
              <SignalCard key={s.key} signal={s} openJournal={openJournal} />
            ))}
          </ul>
          {folded.length > 0 && (
            <Collapsible>
              <CollapsibleTrigger asChild>
                <Button variant="ghost" className="group">
                  <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180" aria-hidden />
                  {folded.length} infos et signaux acquittés
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <ul className="mt-3 space-y-3">
                  {folded.map((s) => (
                    <SignalCard key={s.key} signal={s} openJournal={openJournal} />
                  ))}
                </ul>
              </CollapsibleContent>
            </Collapsible>
          )}
        </div>
      )}
    </Section>
  );
}

function SignalCard({ signal: s, openJournal }: { signal: SecuritySignal; openJournal: OpenJournal }) {
  const queryClient = useQueryClient();
  const me = useAuthStore((state) => state.user?.id);
  const [asking, setAsking] = useState(false);
  const [cutting, setCutting] = useState(false);
  const name = `${s.user.firstName} ${s.user.lastName}`;
  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['audit-signals'] }),
      queryClient.invalidateQueries({ queryKey: ['audit-signal-history'] }),
    ]);

  const ack = async (code?: string) => {
    await api.post('/audit-logs/signals/ack', code ? { key: s.key, code } : { key: s.key });
    await refresh();
  };
  const ackInfo = useMutation({
    mutationFn: () => ack(),
    onError: (err) => toast({ title: apiMessage(err) ?? 'Le signal n’a pas pu être acquitté.', variant: 'destructive' }),
  });
  const cut = useMutation({
    mutationFn: () => api.post(`/users/${s.userId}/revoke-sessions`),
    onSuccess: () => {
      setCutting(false);
      toast({ title: `Les sessions de ${name} sont coupées` });
      void refresh();
    },
    onError: (err) => toast({ title: apiMessage(err) ?? 'Les sessions n’ont pas pu être coupées.', variant: 'destructive' }),
  });
  const day = parisDay(s.at);

  return (
    <li className="rounded-lg border bg-background p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <StatusBadge status={s.level} label={s.acknowledged ? 'Acquitté' : LEVELS[s.level].label} tone={s.acknowledged ? 'neutral' : LEVELS[s.level].tone} />
        <span className="font-medium">{name}</span>
        <span className="text-sm tabular-nums text-muted-foreground">
          {formatLongDate(s.at, true)} · {formatTime(s.at)}
        </span>
      </div>
      <p className="mt-2 text-base">{signalText(s)}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {!s.acknowledged && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => (s.level === 'info' ? ackInfo.mutate() : setAsking(true))}
            disabled={ackInfo.isPending}
          >
            C’est moi
          </Button>
        )}
        {s.level !== 'info' && (
          <Button size="sm" variant="outline" className="text-destructive" onClick={() => setCutting(true)}>
            Déconnecter ses sessions
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => openJournal({ user: { type: 'enum', values: [s.userId] }, createdAt: { type: 'date', from: day, to: day } })}
        >
          Voir dans le journal
        </Button>
      </div>
      <AckDialog open={asking} onOpenChange={setAsking} onConfirm={ack} />
      <ConfirmDialog
        open={cutting}
        onOpenChange={setCutting}
        title={`Déconnecter ${name} ?`}
        description={
          s.userId === me
            ? 'Toutes vos sessions, sur tous vos appareils, sont coupées tout de suite : vous devrez vous reconnecter.'
            : 'Toutes ses sessions, sur tous ses appareils, sont coupées tout de suite. Il faudra se reconnecter avec Google et le code.'
        }
        confirmLabel="Déconnecter"
        variant="destructive"
        loading={cut.isPending}
        onConfirm={() => cut.mutate()}
      />
    </li>
  );
}
