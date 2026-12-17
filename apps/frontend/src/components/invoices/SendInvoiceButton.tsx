import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MeDto } from '@vp/types';
import { Mail, Send } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';

import { useGoogleMail } from '../../hooks/useGoogleMail';
import { apiErrorMessage } from '../../hooks/useMe';
import api from '../../lib/api';
import { invoiceMail } from '../../lib/invoice-mail';
import { type InvoiceDto, invoiceFilename, invoicePdf } from '../../lib/invoices';
import { usePatient } from '../../lib/patient-file';
import { formatDate } from '../../lib/utils';
import { GMAIL_SETTINGS } from '../settings/GoogleMailSection';
import { Field } from '../shared/Field';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { Input } from '../ui/input';
import { Textarea } from '../ui/textarea';
import { toast } from '../ui/toaster';

/**
 * « Envoyer par mail » (« Renvoyer » once sent): she reviews the mail, then it leaves from her
 * Gmail with the PDF attached. Gmail not connected: the button leads to the settings. Patient
 * invoices only: payers have no e-mail.
 */
export function SendInvoiceButton({ invoice, showLabel = false }: { invoice: InvoiceDto; showLabel?: boolean }) {
  const { data: gmail } = useGoogleMail();
  const [open, setOpen] = useState(false);
  if (invoice.recipient === 'PAYER' || !invoice.patientId || !gmail?.enabled) return null;

  const label = invoice.sentAt ? 'Renvoyer' : 'Envoyer par mail';
  const buttonProps = {
    variant: showLabel ? ('outline' as const) : ('ghost' as const),
    size: showLabel ? ('default' as const) : ('icon' as const),
    'aria-label': showLabel ? undefined : `${label} : ${invoiceFilename(invoice)}`,
    title: showLabel ? undefined : label,
  };
  const content = (
    <>
      <Mail aria-hidden />
      {showLabel && label}
    </>
  );

  return (
    <>
      {invoice.sentAt && (
        <span className="text-sm text-muted-foreground">Envoyée le {formatDate(invoice.sentAt, 'dd/MM')}</span>
      )}
      {gmail.connected && !gmail.revoked ? (
        <Button type="button" {...buttonProps} onClick={() => setOpen(true)}>
          {content}
        </Button>
      ) : (
        <Button {...buttonProps} asChild>
          <Link to={GMAIL_SETTINGS}>{content}</Link>
        </Button>
      )}
      {open && <SendInvoiceDialog invoice={invoice} patientId={invoice.patientId} onClose={() => setOpen(false)} />}
    </>
  );
}

/** The PDF made here, sent from her Gmail with the mail she reviewed. */
function useSendInvoice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, subject, body }: { id: string; subject: string; body: string }) => {
      const { blob, filename } = await invoicePdf(id, 'document');
      const form = new FormData();
      form.append('subject', subject);
      form.append('body', body);
      form.append('pdf', blob, filename);
      // The client sends JSON by default: axios would turn the form into JSON, the PDF lost
      return (
        await api.post<InvoiceDto>(`/invoices/${id}/send`, form, { headers: { 'Content-Type': 'multipart/form-data' } })
      ).data;
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['invoices'] }),
  });
}

function SendInvoiceDialog({
  invoice,
  patientId,
  onClose,
}: {
  invoice: InvoiceDto;
  patientId: string;
  onClose: () => void;
}) {
  const { data: patient } = usePatient(patientId);
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: async () => (await api.get<MeDto>('/me')).data });
  const send = useSendInvoice();
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const ready = !!patient && !!me;

  // Prefilled once both are known; hers to edit afterwards
  useEffect(() => {
    if (!patient || !me) return;
    const mail = invoiceMail({ invoice, patient, me });
    setSubject(mail.subject);
    setBody(mail.body);
  }, [ready]);

  const to = patient?.email?.trim();
  const onSend = () =>
    send.mutate(
      { id: invoice.id, subject: subject.trim(), body },
      {
        onSuccess: () => {
          toast({ title: `Facture envoyée à ${to}` });
          onClose();
        },
      },
    );

  return (
    <Dialog open onOpenChange={(next) => !next && !send.isPending && onClose()}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Envoyer {invoiceFilename(invoice)}</DialogTitle>
          <DialogDescription>Relisez le mail : il part de votre Gmail, le PDF joint.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 text-base">
          <p>
            À :{' '}
            {to ? (
              <strong className="break-all">{to}</strong>
            ) : ready ? (
              <span className="text-destructive">Ajoutez l’e-mail du patient dans son dossier.</span>
            ) : (
              '…'
            )}
          </p>
          <Field label="Objet">
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} disabled={!ready} />
          </Field>
          <Field label="Message">
            <Textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} rows={8} disabled={!ready} />
          </Field>
          <p className="text-muted-foreground">
            Pièce jointe : <span>{invoiceFilename(invoice)}</span>
          </p>
          {send.error && (
            <p role="alert" className="text-destructive">
              {apiErrorMessage(send.error, 'Le mail n’est pas parti. Réessayez.')}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={send.isPending}>
            Annuler
          </Button>
          <Button onClick={onSend} disabled={!to || !subject.trim() || send.isPending}>
            <Send aria-hidden />
            {send.isPending ? 'Envoi…' : 'Envoyer'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
