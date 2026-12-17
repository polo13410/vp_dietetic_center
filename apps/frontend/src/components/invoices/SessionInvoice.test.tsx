import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type { SessionInvoicesDto } from '@vp/types';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import api from '../../lib/api';
import { downloadInvoicePdf } from '../../lib/invoices';
import { cancelledInvoice, creditNote, replacement } from '../../test/invoice-fixtures';
import { apiGet, PATIENT_ID, patient, renderWithProviders, sessions } from '../../test/patient-fixtures';
import { useToastStore } from '../ui/toaster';

import { PatientInvoices } from './PatientInvoices';
import { SessionInvoice } from './SessionInvoice';

vi.mock('../../lib/api', () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock('../../lib/invoices', async (original) => ({
  ...(await original<typeof import('../../lib/invoices')>()),
  downloadInvoicePdf: vi.fn(),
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
    expect(screen.getByText('-50,00 € · Annule la 2026-0010')).toBeInTheDocument();
    expect(screen.getByText('50,00 € · Annulée par l’avoir A-2026-0001 · Remplacée par la 2026-0014')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Télécharger l’avoir n° A-2026-0001' })).toBeInTheDocument();
  });
});

describe('Envoyer par mail', () => {
  const tab = { location: { href: '' }, opener: {} as unknown, close: vi.fn() };
  beforeEach(() => {
    tab.location.href = '';
    tab.close.mockReset();
    vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    vi.mocked(api.get).mockImplementation(
      apiGet({
        [`/consultations/${session.id}/invoices`]: { payerInvoice: null, current: replacement, mismatches: [], history: [] },
        [`/patients/${PATIENT_ID}`]: patient,
        '/me': { email: 'valerie@gmail.com', firstName: 'Valérie', lastName: 'Dupont' },
      }) as never,
    );
  });

  it('opens Gmail with the mail ready and downloads the PDF', async () => {
    vi.mocked(downloadInvoicePdf).mockResolvedValue();
    renderWithProviders(<SessionInvoice session={session} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Envoyer par mail' }));
    // Opened in the click itself, or the pop-up blocker stops it
    expect(window.open).toHaveBeenCalledWith('', '_blank');
    await waitFor(() => expect(tab.location.href).toMatch(/^https:\/\/mail\.google\.com\/mail\/\?/));
    expect(new URL(tab.location.href).searchParams.get('to')).toBe(patient.email);
    expect(tab.opener).toBeNull();
    expect(downloadInvoicePdf).toHaveBeenCalledWith(replacement.id);
    expect(useToastStore.getState().toasts.at(-1)?.title).toBe('Le PDF est téléchargé : glissez-le dans le mail');
  });

  it('says so when the browser blocks the Gmail tab', async () => {
    vi.mocked(window.open).mockReturnValue(null);
    vi.mocked(downloadInvoicePdf).mockResolvedValue();
    renderWithProviders(<SessionInvoice session={session} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Envoyer par mail' }));
    await waitFor(() => expect(downloadInvoicePdf).toHaveBeenCalled());
    await waitFor(() =>
      expect(useToastStore.getState().toasts.at(-1)?.title).toBe(
        'Gmail n’a pas pu s’ouvrir : autorisez les fenêtres pop-up pour ce site',
      ),
    );
  });

  it('closes the tab when the PDF cannot be made', async () => {
    vi.mocked(downloadInvoicePdf).mockRejectedValue(new Error('pdf'));
    renderWithProviders(<SessionInvoice session={session} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Envoyer par mail' }));
    await waitFor(() => expect(tab.close).toHaveBeenCalled());
    expect(tab.location.href).toBe('');
    expect(useToastStore.getState().toasts.at(-1)?.title).toBe('Le PDF n’a pas pu être préparé. Réessayez.');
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
