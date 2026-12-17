import { useGoogleLogin } from '@react-oauth/google';
import type { GoogleMailStatusDto } from '@vp/types';
import { AlertTriangle, Mail, Unplug } from 'lucide-react';
import { useState } from 'react';

import { MAIL_SCOPE, useConnectGoogleMail, useDisconnectGoogleMail, useGoogleMail } from '../../hooks/useGoogleMail';
import { apiErrorMessage } from '../../hooks/useMe';
import { ConfirmDialog } from '../shared/ConfirmDialog';
import { Section } from '../shared/Section';
import { Button } from '../ui/button';
import { toast } from '../ui/toaster';

/** Where « Envoyer par mail » sends her when Gmail is not connected */
export const GMAIL_SETTINGS = '/settings#gmail';

/**
 * Settings › Envoi des factures par Gmail, practitioners only: her invoices leave from the Gmail
 * of the account she signs in with. Hidden when the Google connection is off for this deployment.
 */
export function GoogleMailSection({ email }: { email: string }) {
  const configured = !!import.meta.env.VITE_GOOGLE_CLIENT_ID;
  const { data: status } = useGoogleMail(configured);
  // Without the OAuth client (a local setup), Google's popup cannot open: it would throw
  if (!configured || !status?.enabled) return null;
  return <GoogleMailCard status={status} email={email} />;
}

function GoogleMailCard({ status, email }: { status: GoogleMailStatusDto; email: string }) {
  const connect = useConnectGoogleMail();
  const disconnect = useDisconnectGoogleMail();
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const [popupError, setPopupError] = useState(false);

  // Google's consent popup; its one-time code is exchanged by the API
  const openConsent = useGoogleLogin({
    flow: 'auth-code',
    scope: `openid email ${MAIL_SCOPE}`,
    overrideScope: true,
    hint: email,
    onSuccess: ({ code }) => {
      setPopupError(false);
      connect.mutate(code, { onSuccess: () => toast({ title: 'Gmail connecté' }) });
    },
    onError: () => setPopupError(true),
    onNonOAuthError: ({ type }) => setPopupError(type !== 'popup_closed'),
  });
  const connectError = connect.error && apiErrorMessage(connect.error, 'La connexion à Gmail a échoué. Réessayez.');
  const onDisconnect = () =>
    disconnect.mutate(undefined, {
      onSuccess: () => {
        setConfirmDisconnect(false);
        toast({ title: 'Gmail déconnecté' });
      },
      onError: (error) =>
        toast({ title: apiErrorMessage(error, "La déconnexion n'a pas abouti. Réessayez."), variant: 'destructive' }),
    });
  const connectButton = (label: string) => (
    <Button onClick={() => openConsent()} disabled={connect.isPending}>
      <Mail aria-hidden />
      {connect.isPending ? 'Connexion…' : label}
    </Button>
  );

  return (
    <Section
      icon={Mail}
      title="Envoi des factures par Gmail"
      description="Vos factures envoyées au patient depuis votre adresse Gmail, le PDF joint"
      id="gmail"
    >
      <div className="space-y-4 text-base">
        {!status.connected ? (
          <>
            <p>
              Le bouton « Envoyer par mail » d’une facture l’enverra depuis{' '}
              <strong className="break-all">{email}</strong>, après votre relecture. Le mail envoyé reste dans vos
              messages envoyés de Gmail.
            </p>
            <p className="text-muted-foreground">
              L’application peut seulement envoyer des mails : elle ne lit pas votre boîte de réception.
            </p>
            <p className="rounded-lg bg-muted p-4">
              Google affichera « Google n’a pas validé cette application » : cliquez sur{' '}
              <strong>Paramètres avancés</strong>, puis sur <strong>Accéder à l’application</strong>, et cochez
              l’envoi d’e-mails.
            </p>
            {connectButton('Connecter Gmail')}
          </>
        ) : (
          <>
            {status.revoked ? (
              <div role="alert" className="flex gap-3 rounded-lg bg-destructive/10 p-4 text-destructive">
                <AlertTriangle className="mt-0.5 size-5 shrink-0" aria-hidden />
                <p>L’accès à votre Gmail a été retiré. Les factures ne peuvent plus partir : reconnectez-le.</p>
              </div>
            ) : (
              <p>
                Connecté avec <strong className="break-all">{status.googleEmail}</strong>.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              {status.revoked && connectButton('Reconnecter Gmail')}
              <Button variant="outline" onClick={() => setConfirmDisconnect(true)}>
                <Unplug aria-hidden />
                Déconnecter Gmail
              </Button>
            </div>
          </>
        )}
        {(popupError || connectError) && (
          <p role="alert" className="text-destructive">
            {connectError || 'La fenêtre de Google ne s’est pas ouverte. Autorisez les fenêtres pop-up, puis réessayez.'}
          </p>
        )}
      </div>
      <ConfirmDialog
        open={confirmDisconnect}
        onOpenChange={setConfirmDisconnect}
        title="Déconnecter Gmail ?"
        description="Les factures ne pourront plus être envoyées depuis l’application. Les mails déjà envoyés restent dans votre Gmail."
        confirmLabel="Déconnecter"
        variant="destructive"
        loading={disconnect.isPending}
        onConfirm={onDisconnect}
      />
    </Section>
  );
}
