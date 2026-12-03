import type { ActivityDto } from '@vp/types';
import { BadgeCheck, PenLine, Trash2 } from 'lucide-react';
import { useId, useRef, useState } from 'react';

import { useUpdateActivity, useUpdateSignature } from '../../hooks/useMe';
import { adeliError, digitsOnly, rppsError, signatureFileError, siretError } from '../../lib/settings-format';
import { Section } from '../shared/Section';
import { Button } from '../ui/button';

import { AutosaveField, SaveIndicator, type Track, useSaveTracker } from './autosave';

/** Who she is, printed on each invoice (lot 5). Where she consults is in « Mes cabinets ». */
export function ActivitySection({ activity }: { activity: ActivityDto }) {
  const { state, track } = useSaveTracker();
  const { mutateAsync: update } = useUpdateActivity();
  const save = (field: keyof ActivityDto) => (value: string | null) => update({ [field]: value });

  return (
    <Section
      icon={BadgeCheck}
      area="settings"
      title="Mon activité"
      description="Ces informations figurent sur toutes vos factures, quel que soit le cabinet."
      action={<SaveIndicator state={state} />}
    >
      <div className="grid gap-5 sm:grid-cols-6">
        <AutosaveField
          className="sm:col-span-6"
          label="Nom affiché sur les factures"
          hint="Par exemple : Valérie Dupont, diététicienne nutritionniste."
          value={activity.practiceName}
          onSave={save('practiceName')}
          track={track}
        />
        <AutosaveField
          className="sm:col-span-2"
          label="SIRET"
          hint="14 chiffres, sur votre avis de situation Insee."
          value={activity.siret}
          validate={siretError}
          onSave={(siret) => update({ siret: siret && digitsOnly(siret) })}
          track={track}
          inputProps={{ inputMode: 'numeric' }}
        />
        <AutosaveField
          className="sm:col-span-2"
          label="N° RPPS"
          hint="11 chiffres."
          value={activity.rpps}
          validate={rppsError}
          onSave={(rpps) => update({ rpps: rpps && digitsOnly(rpps) })}
          track={track}
          inputProps={{ inputMode: 'numeric' }}
        />
        <AutosaveField
          className="sm:col-span-2"
          label="N° ADELI"
          hint="9 chiffres, si vous en avez un."
          value={activity.adeli}
          validate={adeliError}
          onSave={(adeli) => update({ adeli: adeli && digitsOnly(adeli) })}
          track={track}
          inputProps={{ inputMode: 'numeric' }}
        />
        <AutosaveField
          className="sm:col-span-6"
          label="Mention TVA"
          hint="Celle que votre comptable vous a indiquée, par exemple « TVA non applicable, article 261-4-1° du CGI »."
          value={activity.vatMention}
          onSave={save('vatMention')}
          track={track}
        />
        <AutosaveField
          className="sm:col-span-6"
          label="Mentions en bas de facture"
          hint="Facultatif. Par exemple vos conditions de règlement."
          value={activity.invoiceFooter}
          onSave={save('invoiceFooter')}
          track={track}
          multiline
        />
        <SignatureField className="sm:col-span-6" signature={activity.signature} track={track} />
      </div>
    </Section>
  );
}

/**
 * Her signature, printed at the bottom of the invoices issued from now on (insurers ask for
 * it). Those already issued keep the one they were issued with.
 */
function SignatureField({ signature, track, className }: { signature: string | null; track: Track; className?: string }) {
  const { mutateAsync: change, isPending } = useUpdateSignature();
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const hintId = useId();

  const pick = async (file: File | undefined) => {
    if (input.current) input.current.value = '';
    if (!file) return;
    const problem = signatureFileError(file);
    setError(problem);
    if (!problem) await track(() => change(file));
  };

  return (
    <div className={`space-y-1.5 ${className ?? ''}`}>
      <p className="text-base font-medium">Signature</p>
      <p id={hintId} className="text-sm text-muted-foreground">
        Une image PNG de votre signature (500 Ko au plus), de préférence sur fond transparent. Elle figure sur les
        factures faites à partir de maintenant.
      </p>
      {signature && (
        <div className="flex h-28 w-64 max-w-full items-center justify-center rounded-lg border bg-white p-2">
          <img src={signature} alt="Votre signature" className="max-h-full max-w-full object-contain" />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <input
          ref={input}
          type="file"
          accept="image/png"
          className="sr-only"
          aria-label="Image de la signature"
          aria-describedby={hintId}
          onChange={(event) => void pick(event.target.files?.[0])}
        />
        <Button type="button" variant="outline" disabled={isPending} onClick={() => input.current?.click()}>
          <PenLine className="size-4" aria-hidden />
          {signature ? 'Changer la signature' : 'Ajouter ma signature'}
        </Button>
        {signature && (
          <Button
            type="button"
            variant="ghost"
            disabled={isPending}
            onClick={() => {
              setError(null);
              void track(() => change(null));
            }}
          >
            <Trash2 className="size-4" aria-hidden />
            Retirer
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
