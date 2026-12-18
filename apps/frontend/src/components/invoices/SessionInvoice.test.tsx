import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { SessionInvoicesDto } from '@vp/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import api from '../../lib/api';
import { invoicePdf } from '../../lib/invoices';
import { cancelledInvoice, creditNote, payerInvoice, replacement } from '../../test/invoice-fixtures';
import { apiGet, PATIENT_ID, patient, renderWithProviders, sessions } from '../../test/patient-fixtures';
import { useToastStore } from '../ui/toaster';

import { PatientInvoices } from './PatientInvoices';
import { SendInvoiceButton } from './SendInvoiceButton';
import { SessionInvoice } from './SessionInvoice';

vi.mock('../../lib/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../../lib/invoices', async (original) => ({
  ...(await original<typeof import('../../lib/invoices')>()),
  invoicePdf: vi.fn(),
}));

/** « Suivi 2 » of the test patient: 50 €, not paid yet */
const session = sessions[0];

function mockSession(state: Omit<SessionInvoicesDto, 'payerInvoice'> & Partial<SessionInvoicesDto>) {
  vi.mocked(api.get).mockImplementation(
    apiGet({ [`/consultations/${session.id}/invoices`]: { payerInvoice: null, ...state } }) as never,
  );
}

describe('SessionInvoice', () => {
  beforeEach(() => {
    vi.mocked(api.post).mockReset();
  });

  it('issues the invoice of a session not invoiced yet (« Faire la facture »)', async () => {
    mockSession({ current: null, mismatches: [], history: [] });
    vi.mocked(api.post).mockResolvedValue({ data: { ...replacement, number: '2026-0015' } });
    renderWithProviders(<SessionInvoice session={session} />);

    expect(await screen.findByText(/Pas encore de facture pour cette séance/)).toHaveTextContent('50,00 €');
    fireEvent.click(screen.getByRole('button', { name: 'Faire la facture' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith(`/consultations/${session.id}/invoice`));
  });

  it('asks for the formula first', async () => {
    mockSession({ current: null, mismatches: [], history: [] });
    renderWithProviders(<SessionInvoice session={{ ...session, formulaId: null, formulaLabel: null, priceCents: null }} />);
    expect(await screen.findByText('Choisissez la formule de la séance (avec son prix) pour faire la facture.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Faire la facture' })).toBeDisabled();
  });

  it('says when the invoice no longer matches the session, and corrects it', async () => {
    mockSession({ current: replacement, mismatches: ['price', 'paymentMethod'], history: [] });
    vi.mocked(api.post).mockResolvedValue({ data: { ...replacement, number: '2026-0015' } });
    renderWithProviders(<SessionInvoice session={session} />);

    const banner = await screen.findByRole('status');
    expect(banner).toHaveTextContent(
      'La facture n° 2026-0014 ne correspond plus à la séance : le prix et le moyen de paiement ont changé.',
    );
    fireEvent.click(within(banner).getByRole('button', { name: 'Corriger la facture' }));
    const dialog = await screen.findByRole('dialog', { name: 'Corriger la facture n° 2026-0014 ?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Corriger la facture' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/invoices/i-14/correct'));
  });

  it('cancels the invoice with an optional reason (« Annuler la facture »)', async () => {
    mockSession({ current: replacement, mismatches: [], history: [] });
    vi.mocked(api.post).mockResolvedValue({ data: { ...creditNote, number: 'A-2026-0002' } });
    renderWithProviders(<SessionInvoice session={session} />);

    expect(await screen.findByText('Facture n° 2026-0014')).toBeInTheDocument();
    expect(screen.getByText('Acquittée')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Annuler la facture' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Motif'), { target: { value: 'Séance offerte' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Annuler la facture' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/invoices/i-14/cancel', { reason: 'Séance offerte' }));
  });

  it('lists the cancelled invoice and its credit note, struck through, with their links', async () => {
    mockSession({ current: replacement, mismatches: [], history: [creditNote, cancelledInvoice] });
    renderWithProviders(<SessionInvoice session={session} />);

    expect(await screen.findByText('Facture n° 2026-0010')).toHaveClass('line-through');
    expect(screen.getByText('Avoir n° A-2026-0001')).toHaveClass('line-through');
    expect(screen.getByText('−50,00 € · Annule la 2026-0010')).toBeInTheDocument();
    expect(screen.getByText('50,00 € · Annulée par l’avoir A-2026-0001 · Remplacée par la 2026-0014')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Télécharger l’avoir n° A-2026-0001' })).toBeInTheDocument();
  });
});

describe('Envoyer par mail', () => {
  const gmail = { enabled: true, connected: true, googleEmail: 'valerie@gmail.com', revoked: false };
  const routes = (overrides: Record<string, unknown> = {}) =>
    apiGet({
      [`/consultations/${session.id}/invoices`]: { payerInvoice: null, current: replacement, mismatches: [], history: [] },
      [`/patients/${PATIENT_ID}`]: patient,
      '/me': { email: 'valerie@gmail.com', firstName: 'Valérie', lastName: 'Dupont' },
      '/me/google-mail': gmail,
      ...overrides,
    }) as never;

  beforeEach(() => {
    vi.mocked(api.get).mockImplementation(routes());
    vi.mocked(api.post).mockReset();
    vi.mocked(invoicePdf).mockResolvedValue({ blob: new Blob(['%PDF-1.4']), filename: 'facture-2026-0014.pdf' });
  });

  const openDialog = async () => {
    renderWithProviders(<SessionInvoice session={session} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Envoyer par mail' }));
    return screen.findByRole('dialog');
  };

  it('shows the mail to review, then sends it as edited', async () => {
    const dialog = await openDialog();
    expect(await within(dialog).findByText(patient.email!)).toBeInTheDocument();
    expect(within(dialog).getByText('facture-2026-0014.pdf')).toBeInTheDocument();
    const subject = await within(dialog).findByLabelText('Objet');
    expect(subject).toHaveValue('Facture n° 2026-0014');
    const message = within(dialog).getByLabelText('Message');
    expect((message as HTMLTextAreaElement).value).toMatch(/^Bonjour Martine,/);
    fireEvent.change(message, { target: { value: 'Bonjour Martine, voici la facture.' } });

    vi.mocked(api.post).mockResolvedValue({ data: { ...replacement, sentAt: '2026-12-17T10:00:00.000Z' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Envoyer' }));
    await waitFor(() => expect(api.post).toHaveBeenCalled());
    const [url, form, config] = vi.mocked(api.post).mock.calls[0] as [string, FormData, unknown];
    // The API client sends JSON by default: a file needs a multipart body
    expect(config).toEqual({ headers: { 'Content-Type': 'multipart/form-data' } });
    expect(url).toBe(`/invoices/${replacement.id}/send`);
    expect(form.get('subject')).toBe('Facture n° 2026-0014');
    expect(form.get('body')).toBe('Bonjour Martine, voici la facture.');
    expect(form.get('pdf')).toBeInstanceOf(Blob);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(useToastStore.getState().toasts.at(-1)?.title).toBe(`Facture envoyée à ${patient.email}`);
  });

  it('keeps the dialog and the text when the sending fails', async () => {
    const dialog = await openDialog();
    await within(dialog).findByText(patient.email!);
    const message = within(dialog).getByLabelText('Message');
    fireEvent.change(message, { target: { value: 'Mon texte' } });
    vi.mocked(api.post).mockRejectedValue({ response: { data: { message: 'Connectez Gmail dans les réglages' } } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Envoyer' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Connectez Gmail dans les réglages');
    expect(within(dialog).getByLabelText('Message')).toHaveValue('Mon texte');
  });

  it('asks for the e-mail of the patient first', async () => {
    vi.mocked(api.get).mockImplementation(routes({ [`/patients/${PATIENT_ID}`]: { ...patient, email: null } }));
    const dialog = await openDialog();
    expect(await within(dialog).findByText(/Ajoutez l’e-mail du patient/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Envoyer' })).toBeDisabled();
  });

  it('leads to the settings while Gmail is not connected', async () => {
    vi.mocked(api.get).mockImplementation(routes({ '/me/google-mail': { ...gmail, connected: false, googleEmail: null } }));
    renderWithProviders(<SessionInvoice session={session} />);
    expect(await screen.findByRole('link', { name: 'Envoyer par mail' })).toHaveAttribute('href', '/settings#gmail');
  });

  it('has no button for a payer invoice', async () => {
    renderWithProviders(<SendInvoiceButton invoice={payerInvoice} showLabel />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/me/google-mail'));
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('says when it was sent, and offers to send it again', async () => {
    vi.mocked(api.get).mockImplementation(
      routes({
        [`/consultations/${session.id}/invoices`]: {
          payerInvoice: null,
          current: { ...replacement, sentAt: `${new Date().getFullYear()}-12-17T10:00:00.000Z` },
          mismatches: [],
          history: [],
        },
      }),
    );
    renderWithProviders(<SessionInvoice session={session} />);
    // Beside the amount and the date it was made, not among the buttons
    expect(await screen.findByText(/· envoyée le .*17 décembre/)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Renvoyer par mail' })).toBeInTheDocument();
  });

  it('marks a sent invoice in the list: under its status, and on the mail button', async () => {
    vi.mocked(api.get).mockImplementation(
      routes({
        [`/patients/${PATIENT_ID}/invoices`]: {
          invoices: [{ ...replacement, sentAt: `${new Date().getFullYear()}-12-17T10:00:00.000Z` }, creditNote],
          totals: { collectedCents: 5000, unpaidCents: 0, count: 1, byPaymentMethod: {} },
        },
      }),
    );
    renderWithProviders(<PatientInvoices patientId={PATIENT_ID} />);
    const [sent, other] = (await screen.findAllByRole('row')).slice(1);
    expect(within(sent).getByText('envoyée le 17 décembre')).toBeInTheDocument();
    const button = await within(sent).findByRole('button', {
      name: 'Renvoyer par mail : facture-2026-0014.pdf, envoyée le 17 décembre',
    });
    expect(button).toHaveAttribute('title', 'Envoyée le 17 décembre · renvoyer par mail');
    expect(within(other).queryByText(/envoyée le/)).not.toBeInTheDocument();
  });
});


describe('PatientInvoices', () => {
  it('lists the patient’s invoices with what they paid', async () => {
    vi.mocked(api.get).mockImplementation(
      apiGet({
        [`/patients/${PATIENT_ID}/invoices`]: {
          invoices: [replacement, creditNote, cancelledInvoice],
          totals: { collectedCents: 5000, unpaidCents: 0, count: 1, byPaymentMethod: {} },
        },
      }) as never,
    );
    renderWithProviders(<PatientInvoices patientId={PATIENT_ID} />);
    expect(await screen.findByText('Réglé : 50,00 €')).toBeInTheDocument();
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    expect(within(rows[2]).getByText('2026-0010')).toHaveClass('line-through');
    expect(within(rows[2]).getByText('Annulée')).toBeInTheDocument();
  });

  it('explains where invoices come from when there is none', async () => {
    vi.mocked(api.get).mockImplementation(
      apiGet({ [`/patients/${PATIENT_ID}/invoices`]: { invoices: [], totals: { collectedCents: 0, unpaidCents: 0, count: 0 } } }) as never,
    );
    renderWithProviders(<PatientInvoices patientId={PATIENT_ID} />);
    expect(await screen.findByText('Aucune facture pour l’instant')).toBeInTheDocument();
  });
});
