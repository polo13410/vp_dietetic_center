import type { SecuritySignal } from '../../lib/audit';

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`;

/** What happened, in one plain sentence with the measure and what is usual. */
export function signalText(s: SecuritySignal): string {
  const name = `${s.user.firstName} ${s.user.lastName}`;
  switch (s.rule) {
    case 'failed_2fa':
      return `${plural(s.value ?? 3, 'code')} de double authentification refusé${(s.value ?? 3) > 1 ? 's' : ''} en moins d’une heure`;
    case 'volume':
      return `${s.value} dossiers ouverts en une heure (habituellement ${s.usual} au plus)`;
    case 'new_device':
      return `Connexion depuis un nouvel appareil : ${s.detail}`;
    case 'device_mismatch':
      return `Le même appareil a changé de navigateur : ${s.detail}`;
    case 'two_networks':
      return `Deux réseaux en moins de 10 minutes : ${s.detail}`;
    case 'new_network':
      return `Connexion depuis un nouveau réseau : ${s.detail}`;
    case 'off_hours':
      return `Activité à une heure inhabituelle (${s.detail}, ${(s.usual ?? 0).toLocaleString('fr-FR')} % de son activité d’habitude)`;
    case 'account_change':
      return `${name} a modifié un compte`;
  }
}
