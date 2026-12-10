import { useState } from 'react';

import { apiMessage } from '../../lib/patient-import';
import { Field } from '../shared/Field';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';

/**
 * « C’est moi » on a signal to check: the code of the authenticator app proves it, so someone
 * using a stolen session cannot hide what gave them away. A wrong code keeps the dialog open.
 */
export function AckDialog({
  open,
  onOpenChange,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (code: string) => Promise<unknown>;
}) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [sending, setSending] = useState(false);

  const close = (next: boolean) => {
    if (!next) {
      setCode('');
      setError(undefined);
    }
    onOpenChange(next);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setError(undefined);
    try {
      await onConfirm(code.trim());
      close(false);
    } catch (err) {
      setError(apiMessage(err) ?? 'Le signal n’a pas pu être acquitté. Réessayez.');
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-[425px]">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>C’est bien vous ?</DialogTitle>
            <DialogDescription>
              Tapez le code affiché par votre application d’authentification, ou un code de secours.
            </DialogDescription>
          </DialogHeader>
          <Field label="Code" error={error}>
            <Input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              inputMode="numeric"
              autoComplete="one-time-code"
              autoFocus
              required
            />
          </Field>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => close(false)} disabled={sending}>
              Annuler
            </Button>
            <Button type="submit" disabled={sending || !code.trim()}>
              Valider
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
