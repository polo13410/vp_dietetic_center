import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import api from '../../lib/api';
import { normalizeName } from '../../lib/utils';
import { Field } from '../shared/Field';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';
import { toast } from '../ui/toaster';

interface PurgePatientDialogProps {
  patient: { id: string; firstName: string; lastName: string };
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const DELETED = [
  'son dossier médical et ses coordonnées',
  'ses mesures',
  'ses séances',
  'ses rendez-vous et les tâches liées',
  'ses documents',
  'les événements de ses rendez-vous dans votre Google Agenda',
];

/**
 * « Supprimer définitivement » an archived patient. Nothing can be undone: the practitioner types
 * the patient's name to confirm. Her issued invoices stay (kept 10 years by law).
 */
export function PurgePatientDialog({ patient, open, onOpenChange }: PurgePatientDialogProps) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [typed, setTyped] = useState('');
  const name = `${patient.firstName} ${patient.lastName}`;
  const matches = normalizeName(typed) === normalizeName(name);
  const close = () => {
    setTyped('');
    onOpenChange(false);
  };

  const purge = useMutation({
    mutationFn: () =>
      api.post<{ id: string; cleanupPending: boolean }>(`/patients/${patient.id}/purge`, { confirmName: typed }),
    onSuccess: ({ data }) => {
      close();
      navigate('/patients', { replace: true });
      queryClient.removeQueries({ queryKey: ['patient', patient.id] });
      for (const key of ['patients', 'appointments', 'dashboard', 'tasks', 'invoices', 'search']) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      toast({
        title: `Le dossier de ${name} est supprimé`,
        description: data?.cleanupPending
          ? 'Certains documents ou événements de votre Google Agenda n’ont pas pu être effacés. Prévenez la personne qui gère l’application.'
          : 'Ses factures émises sont conservées.',
      });
    },
    onError: () =>
      toast({ title: 'Le dossier n’a pas été supprimé. Vérifiez le nom saisi et réessayez.', variant: 'destructive' }),
  });

  return (
    <Dialog open={open} onOpenChange={(next) => !next && !purge.isPending && close()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Supprimer définitivement le dossier de {name} ?</DialogTitle>
          <DialogDescription>Cette suppression ne peut pas être annulée.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (matches && !purge.isPending) purge.mutate();
          }}
        >
          <div className="space-y-1.5">
            <p className="text-base font-medium">Ce qui sera supprimé</p>
            <ul className="list-disc space-y-0.5 pl-5 text-base" aria-label="Ce qui sera supprimé">
              {DELETED.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <div className="space-y-1.5">
            <p className="text-base font-medium">Ce qui est conservé</p>
            <p className="text-base text-muted-foreground">
              Ses factures émises, conservées 10 ans comme la loi l’exige. Elles gardent son nom et son adresse.
            </p>
          </div>
          <Field label="Pour confirmer, saisissez son prénom et son nom" hint={name}>
            <Input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              disabled={purge.isPending}
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} disabled={purge.isPending}>
              Annuler
            </Button>
            <Button type="submit" variant="destructive" disabled={!matches || purge.isPending}>
              {purge.isPending ? 'Suppression…' : 'Supprimer définitivement'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
