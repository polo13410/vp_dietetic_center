import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import api from '../../lib/api';

import { PurgePatientDialog } from './PurgePatientDialog';

vi.mock('../../lib/api', () => ({ default: { post: vi.fn() } }));
const toast = vi.hoisted(() => vi.fn());
vi.mock('../ui/toaster', () => ({ toast }));
const post = vi.mocked(api.post);

const patient = { id: 'p-1', firstName: 'Marie-Hélène', lastName: 'Dupont' };

function renderDialog(onOpenChange = vi.fn()) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const remove = vi.spyOn(queryClient, 'removeQueries');
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/patients/p-1']}>
        <Routes>
          <Route path="/patients/:id" element={<PurgePatientDialog patient={patient} open onOpenChange={onOpenChange} />} />
          <Route path="/patients" element={<p>Liste des patients</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { invalidate, remove, onOpenChange };
}

describe('PurgePatientDialog', () => {
  beforeEach(() => vi.clearAllMocks());

  it('says what is deleted and what is kept', () => {
    renderDialog();
    const dialog = screen.getByRole('dialog', { name: /Supprimer définitivement le dossier de Marie-Hélène Dupont/ });
    const deleted = within(dialog).getByRole('list', { name: 'Ce qui sera supprimé' });
    const items = within(deleted).getAllByRole('listitem').map((li) => li.textContent);
    expect(items.join(' | ')).toMatch(/dossier.*mesures.*séances.*rendez-vous.*documents.*Google Agenda/);
    expect(within(dialog).getByText(/Ses factures émises, conservées 10 ans/)).toBeInTheDocument();
  });

  it('stays disabled until her full name is typed (case, accents and spaces aside)', async () => {
    renderDialog();
    const confirm = screen.getByRole('button', { name: 'Supprimer définitivement' });
    const input = screen.getByLabelText('Pour confirmer, saisissez son prénom et son nom');
    expect(confirm).toBeDisabled();

    await userEvent.type(input, 'Marie Dupont');
    expect(confirm).toBeDisabled();
    await userEvent.type(input, '{Enter}');
    expect(post).not.toHaveBeenCalled();

    await userEvent.clear(input);
    await userEvent.type(input, '  marie-helene   DUPONT ');
    expect(confirm).toBeEnabled();
  });

  it('deletes, then goes back to the list and forgets her', async () => {
    post.mockResolvedValue({ data: { id: 'p-1', cleanupPending: false } });
    const { invalidate, remove, onOpenChange } = renderDialog();
    await userEvent.type(screen.getByLabelText(/saisissez son prénom et son nom/), 'Marie-Hélène Dupont');
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer définitivement' }));

    expect(post).toHaveBeenCalledWith('/patients/p-1/purge', { confirmName: 'Marie-Hélène Dupont' });
    expect(await screen.findByText('Liste des patients')).toBeInTheDocument();
    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(remove).toHaveBeenCalledWith({ queryKey: ['patient', 'p-1'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['patients'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['appointments'] });
    expect(toast).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Le dossier de Marie-Hélène Dupont est supprimé', description: 'Ses factures émises sont conservées.' }),
    );
  });

  it('says when files or calendar events are left behind', async () => {
    post.mockResolvedValue({ data: { id: 'p-1', cleanupPending: true } });
    renderDialog();
    await userEvent.type(screen.getByLabelText(/saisissez son prénom et son nom/), 'Marie-Hélène Dupont{Enter}');
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringMatching(/n’ont pas pu être effacés/) })),
    );
  });

  it('stays open on a refusal', async () => {
    post.mockRejectedValue(new Error('400'));
    const { onOpenChange } = renderDialog();
    await userEvent.type(screen.getByLabelText(/saisissez son prénom et son nom/), 'Marie-Hélène Dupont{Enter}');
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' })));
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.queryByText('Liste des patients')).not.toBeInTheDocument();
  });
});
