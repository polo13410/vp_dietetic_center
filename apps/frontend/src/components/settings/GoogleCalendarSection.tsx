import { useGoogleLogin } from '@react-oauth/google';
import type { GoogleCalendarStatusDto } from '@vp/types';
import { AlertTriangle, CalendarCheck, Check, Clock, RefreshCw, Unplug } from 'lucide-react';
import { useState } from 'react';

import {
  CALENDAR_SCOPE,
  GOOGLE_EVENT_COLORS,
  useConnectGoogleCalendar,
  useDisconnectGoogleCalendar,
  useGoogleCalendar,
  useResyncGoogleCalendar,
  useUpdateGoogleCalendar,
} from '../../hooks/useGoogleCalendar';
import { apiErrorMessage } from '../../hooks/useMe';
import { cn } from '../../lib/utils';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { Section } from '../shared/Section';
import { Button } from '../ui/button';
import { toast } from '../ui/toaster';

/** The OAuth client of the app (same as the sign-in button) */
const hasClientId = () => !!import.meta.env.VITE_GOOGLE_CLIENT_ID;

function appointments(count: number) {
  return `${count} rendez-vous`;
}

/**
 * Settings › Google Agenda (lot 17), practitioners only: her appointments go to the Google
 * Calendar of the account she signs in with, and the patients she invites get Google's e-mails.
 * Hidden when the sync is off for this deployment.
 */
export function GoogleCalendarSection({ email }: { email: string }) {
  const configured = hasClientId();
  const { data: status } = useGoogleCalendar(configured);
  // Without the OAuth client (a local setup), Google's popup cannot open: it would throw
  if (!configured || !status?.enabled) return null;
  return <GoogleCalendarCard status={status} email={email} />;
}

function GoogleCalendarCard({ status, email }: { status: GoogleCalendarStatusDto; email: string }) {
  const connect = useConnectGoogleCalendar();
  const update = useUpdateGoogleCalendar();
  const disconnect = useDisconnectGoogleCalendar();
  const resync = useResyncGoogleCalendar();
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [popupError, setPopupError] = useState(false);

  // Google's consent popup; its one-time code is exchanged by the API
  const openConsent = useGoogleLogin({
    flow: 'auth-code',
    scope: `openid email ${CALENDAR_SCOPE}`,
    overrideScope: true,
    hint: email,
    onSuccess: ({ code }) => {
      setPopupError(false);
      connect.mutate(code, {
        onSuccess: () => toast({ title: 'Google Agenda connecté' }),
      });
    },
    onError: () => setPopupError(true),
    onNonOAuthError: ({ type }) => setPopupError(type !== 'popup_closed'),
  });

  const connectError =
    connect.error && apiErrorMessage(connect.error, 'La connexion à Google Agenda a échoué. Réessayez.');

  const onResync = () =>
    resync.mutate(undefined, {
      onSuccess: ({ sent, pending }) =>
        toast({
          title:
            sent + pending === 0
              ? 'Tout est déjà dans Google Agenda'
              : `${appointments(sent)} envoyé${sent > 1 ? 's' : ''} à Google Agenda`,
          ...(pending > 0 && {
            description: `${appointments(pending)} pas encore envoyé${pending > 1 ? 's' : ''} : Google n’a pas répondu. Cliquez sur « Synchroniser mes rendez-vous » dans un moment.`,
          }),
        }),
      onError: (error) =>
        toast({ title: apiErrorMessage(error, "Les rendez-vous n'ont pas été envoyés. Réessayez."), variant: 'destructive' }),
    });

  const onDisconnect = () =>
    disconnect.mutate(undefined, {
      onSuccess: () => {
        setConfirmDisconnect(false);
        toast({ title: 'Google Agenda déconnecté' });
      },
      onError: (error) =>
        toast({ title: apiErrorMessage(error, "La déconnexion n'a pas abouti. Réessayez."), variant: 'destructive' }),
    });

  const connectButton = (label: string) => (
    <Button onClick={() => openConsent()} disabled={connect.isPending}>
      <CalendarCheck aria-hidden />
      {connect.isPending ? 'Connexion…' : label}
    </Button>
  );

  return (
    <Section
      icon={CalendarCheck}
      area="settings"
      title="Google Agenda"
      description="Vos rendez-vous dans votre agenda Google, et l'invitation envoyée au patient."
    >
      <div className="space-y-4 text-base">
        {!status.connected ? (
          <>
            <p>
              Chaque rendez-vous saisi ici sera ajouté au Google Agenda de{' '}
              <strong className="break-all">{email}</strong>, et mis à jour s’il est déplacé ou annulé. Si vous le
              choisissez, le patient reçoit l’invitation par e-mail.
            </p>
            <p className="text-muted-foreground">
              Seuls la date, le lieu et votre nom partent chez Google, jamais la note du rendez-vous ni le dossier
              du patient.
            </p>
            <p className="rounded-lg bg-muted p-4">
              Google affichera « Google n’a pas validé cette application » : cliquez sur{' '}
              <strong>Paramètres avancés</strong>, puis sur <strong>Accéder à l’application</strong>, et cochez
              l’accès à Google Agenda.
            </p>
            {connectButton('Connecter mon Google Agenda')}
          </>
        ) : (
          <>
            {status.revoked ? (
              <div role="alert" className="flex gap-3 rounded-lg bg-destructive/10 p-4 text-destructive">
                <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden />
                <p>
                  L’accès à votre Google Agenda a été retiré. Les rendez-vous n’y sont plus ajoutés : reconnectez-le.
                </p>
              </div>
            ) : (
              <>
                <p>
                  Connecté avec <strong className="break-all">{status.googleEmail}</strong>.
                </p>
                <p className="text-muted-foreground">
                  Vos rendez-vous sont ajoutés à votre agenda principal : l’invitation reçue par le patient vient
                  ainsi de votre adresse Gmail.
                </p>
              </>
            )}

            {status.revoked && connectButton('Reconnecter mon Google Agenda')}

            {!status.revoked && (
              <>
                <ColorPicker colorId={status.colorId} />
                <label className="flex min-h-11 items-center gap-3">
                  <input
                    type="checkbox"
                    className="size-5 accent-primary"
                    checked={status.inviteByDefault}
                    disabled={update.isPending}
                    onChange={(e) =>
                      update.mutate({ inviteByDefault: e.target.checked }, {
                        onError: () =>
                          toast({ title: "Le réglage n'a pas été enregistré. Réessayez.", variant: 'destructive' }),
                      })
                    }
                  />
                  Inviter le patient par défaut sur un nouveau rendez-vous
                </label>
                <div className="space-y-2">
                  {status.pendingCount > 0 && (
                    <p className="flex items-start gap-2">
                      <Clock className="mt-1 size-4 shrink-0" aria-hidden />
                      {appointments(status.pendingCount)} pas encore dans votre agenda : Google n’a pas répondu.
                    </p>
                  )}
                  <Button variant="outline" onClick={onResync} disabled={resync.isPending}>
                    <RefreshCw aria-hidden />
                    {resync.isPending ? 'Synchronisation…' : 'Synchroniser mes rendez-vous'}
                  </Button>
                  <p className="text-sm text-muted-foreground">
                    Envoie ce qui n’est pas encore dans votre agenda, dont vos rendez-vous à venir pris avant la
                    connexion (sans e-mail aux patients pour ceux-là).
                  </p>
                </div>
              </>
            )}

            <Button variant="ghost" onClick={() => setConfirmDisconnect(true)} disabled={disconnect.isPending}>
              <Unplug aria-hidden />
              Déconnecter Google Agenda
            </Button>
          </>
        )}

        {(connectError || popupError) && (
          <p role="alert" className="text-destructive">
            {connectError || "La fenêtre de Google ne s'est pas ouverte. Autorisez les fenêtres pop-up, puis réessayez."}
          </p>
        )}
      </div>

      <ConfirmDialog
        open={confirmDisconnect}
        onOpenChange={setConfirmDisconnect}
        title="Déconnecter Google Agenda ?"
        description="Les nouveaux rendez-vous n’y seront plus ajoutés. Ceux déjà dans votre agenda y restent."
        confirmLabel="Déconnecter"
        variant="destructive"
        loading={disconnect.isPending}
        onConfirm={onDisconnect}
      />
    </Section>
  );
}

const COLOR_CHOICES: { id: string | null; name: string; hex: string | null }[] = [
  { id: null, name: 'Couleur de l’agenda', hex: null },
  ...GOOGLE_EVENT_COLORS,
];

/**
 * The colour of her appointments in Google Calendar, among Google's event colours (named as in
 * her calendar). It goes with the appointments sent from now on.
 */
function ColorPicker({ colorId }: { colorId: string | null }) {
  const update = useUpdateGoogleCalendar();

  const choose = (id: string | null) =>
    update.mutate(
      { colorId: id },
      {
        onError: (error) =>
          toast({ title: apiErrorMessage(error, "La couleur n'a pas été enregistrée. Réessayez."), variant: 'destructive' }),
      },
    );

  return (
    <fieldset className="space-y-2" aria-describedby="google-event-color-hint">
      <legend className="text-base font-medium">Couleur des rendez-vous dans Google Agenda</legend>
      <p id="google-event-color-hint" className="text-sm text-muted-foreground">
        Pour les rendez-vous ajoutés ou modifiés à partir de maintenant.
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
        {COLOR_CHOICES.map(({ id, name, hex }) => {
          const checked = colorId === id;
          return (
            <label
              key={id ?? 'calendar'}
              className={cn(
                'flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 transition-colors focus-within:ring-2 focus-within:ring-ring',
                checked ? 'border-primary bg-accent' : 'border-input hover:bg-muted',
                update.isPending && 'cursor-wait opacity-70',
              )}
            >
              <input
                type="radio"
                name="google-event-color"
                value={id ?? ''}
                checked={checked}
                disabled={update.isPending}
                onChange={() => choose(id)}
                className="sr-only"
              />
              <span
                aria-hidden
                className={cn(
                  'flex size-6 shrink-0 items-center justify-center rounded-full',
                  hex ? 'text-white' : 'border-2 border-dashed border-muted-foreground text-foreground',
                )}
                // Google's own colour, so the swatch looks like the event in her calendar
                style={hex ? { backgroundColor: hex } : undefined}
              >
                {checked && <Check className="size-4" />}
              </span>
              <span className="text-base">{name}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
