import type { MeDto } from '@vp/types';
import { Lock, UserRound } from 'lucide-react';

import { useUpdateMe } from '../../hooks/useMe';
import { phoneError } from '../../lib/settings-format';
import { Section } from '../shared/Section';
import { Input } from '../ui/input';

import { AutosaveField, SaveIndicator, useSaveTracker } from './autosave';

export function ProfileSection({ me }: { me: MeDto }) {
  const { state, track } = useSaveTracker();
  const { mutateAsync: update } = useUpdateMe();

  return (
    <Section
      icon={UserRound}
      title="Mon profil"
      description="Votre nom et votre téléphone"
      action={<SaveIndicator state={state} />}
    >
      <div className="grid grid-fields gap-5">
        <AutosaveField
          label="Prénom"
          value={me.firstName}
          requiredMessage="Le prénom ne peut pas être vide."
          onSave={(firstName) => update({ firstName: firstName ?? '' })}
          track={track}
          inputProps={{ autoComplete: 'given-name' }}
        />
        <AutosaveField
          label="Nom"
          value={me.lastName}
          requiredMessage="Le nom ne peut pas être vide."
          onSave={(lastName) => update({ lastName: lastName ?? '' })}
          track={track}
          inputProps={{ autoComplete: 'family-name' }}
        />
        <AutosaveField
          label="Téléphone"
          hint={me.role === 'PRATICIENNE' ? 'Il figure sur vos factures' : undefined}
          value={me.phone}
          validate={phoneError}
          onSave={(phone) => update({ phone })}
          track={track}
          inputProps={{ type: 'tel', inputMode: 'tel', autoComplete: 'tel', placeholder: '06 12 34 56 78' }}
        />
        {/* Read only: still shaped like a field, so the row stays aligned (docs/DESIGN.md § 6, Field) */}
        <div className="space-y-2">
          <label htmlFor="profile-email" className="block text-base font-medium">
            Adresse e-mail
          </label>
          <div className="relative">
            <Input
              id="profile-email"
              readOnly
              value={me.email}
              aria-describedby="profile-email-hint"
              className="truncate pr-10"
            />
            <Lock className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          </div>
          <p id="profile-email-hint" className="text-sm text-muted-foreground">
            {me.role === 'ADMIN'
              ? 'Elle sert à vous connecter. Elle se modifie dans « Utilisateurs ».'
              : 'Elle sert à vous connecter. Pour la changer, contactez la personne qui gère l’application.'}
          </p>
        </div>
      </div>
    </Section>
  );
}
