import { useQueryClient } from '@tanstack/react-query';
import type { MeDto } from '@vp/types';
import { Mail } from 'lucide-react';
import { useState } from 'react';

import api from '../../lib/api';
import { invoiceMailUrl } from '../../lib/invoice-mail';
import { downloadInvoicePdf, type InvoiceDto, invoiceFilename } from '../../lib/invoices';
import type { Patient } from '../../lib/patient-file';
import { Button } from '../ui/button';
import { toast } from '../ui/toaster';

/**
 * « Envoyer par mail »: downloads the PDF and opens Gmail on her account with the mail ready; she
 * drags the PDF in. Patient invoices only: payers have no e-mail.
 */
export function SendInvoiceButton({ invoice, showLabel = false }: { invoice: InvoiceDto; showLabel?: boolean }) {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState(false);
  const patientId = invoice.patientId;
  if (invoice.recipient === 'PAYER' || !patientId) return null;

  const send = async () => {
    // Opened in the click itself, before any await, or the pop-up blocker stops it
    const tab = window.open('', '_blank');
    setPending(true);
    try {
      const [patient, me] = await Promise.all([
        queryClient.fetchQuery({
          queryKey: ['patient', patientId],
          queryFn: async () => (await api.get<Patient>(`/patients/${patientId}`)).data,
        }),
        queryClient.fetchQuery({ queryKey: ['me'], queryFn: async () => (await api.get<MeDto>('/me')).data }),
        downloadInvoicePdf(invoice.id),
      ]);
      if (!tab) {
        toast({ title: 'Gmail n’a pas pu s’ouvrir : autorisez les fenêtres pop-up pour ce site', variant: 'destructive' });
        return;
      }
      tab.opener = null;
      tab.location.href = invoiceMailUrl({ invoice, patient, me });
      toast({ title: 'Le PDF est téléchargé : glissez-le dans le mail' });
    } catch {
      tab?.close();
      toast({ title: 'Le PDF n’a pas pu être préparé. Réessayez.', variant: 'destructive' });
    } finally {
      setPending(false);
    }
  };

  const label = `Envoyer ${invoiceFilename(invoice)} par mail`;
  return (
    <Button
      type="button"
      variant={showLabel ? 'outline' : 'ghost'}
      size={showLabel ? 'default' : 'icon'}
      onClick={send}
      disabled={pending}
      aria-label={showLabel ? undefined : label}
      title={showLabel ? undefined : 'Envoyer par mail'}
    >
      <Mail aria-hidden />
      {showLabel && 'Envoyer par mail'}
    </Button>
  );
}
