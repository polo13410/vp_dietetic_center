import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import api from '../../lib/api';

import AppointmentsPage from './AppointmentsPage';

vi.mock('../../lib/api', () => ({
  default: { get: vi.fn().mockResolvedValue({ data: { data: [] } }), post: vi.fn(), patch: vi.fn() },
}));

function renderAgenda(url: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[url]}>
        <AppointmentsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('AppointmentsPage week view', () => {
  it('shows the whole week, weekend included, even when nothing is booked', () => {
    // Wednesday 25 November 2026: the week runs from Monday 23 to Sunday 29
    renderAgenda('/appointments?view=week&date=2026-11-25');
    expect(screen.getByText('23 nov.')).toBeInTheDocument();
    expect(screen.getByText('28 nov.')).toBeInTheDocument();
    expect(screen.getByText('29 nov.')).toBeInTheDocument();
  });

  it('books an appointment on the Sunday slot that was clicked', () => {
    renderAgenda('/appointments?view=week&date=2026-11-25');
    fireEvent.click(screen.getByRole('button', { name: 'Nouveau rendez-vous le dimanche 29 novembre à 10 h 00' }));
    expect(screen.getByLabelText(/^Date du rendez-vous/)).toHaveValue('29/11/2026');
    expect(screen.getByLabelText(/^Heure/)).toHaveValue('10:00');
  });
});

describe('AppointmentsPage list view', () => {
  const listed = {
    id: 'a1',
    patientId: 'p1',
    startAt: '2026-12-10T09:00:00.000Z',
    duration: 45,
    type: 'IN_PERSON',
    status: 'SCHEDULED',
    formula: { label: 'Suivi' },
    patient: { firstName: 'Marie', lastName: 'Dupont' },
  };
  const lastBody = () => vi.mocked(api.post).mock.calls.at(-1)![1] as Record<string, unknown>;

  beforeEach(() => {
    vi.mocked(api.post).mockReset();
    vi.mocked(api.post).mockResolvedValue({ data: { data: [listed], meta: { total: 1, page: 1, totalPages: 1 } } });
    vi.mocked(api.get).mockImplementation(async (url: string) =>
      url === '/appointments/formula-labels' ? { data: ['Bilan', 'Suivi 45 min'] } : { data: { data: [] } },
    );
  });

  it('opens on the appointments to come, by date, and sorts by a column', async () => {
    renderAgenda('/appointments?view=list');
    await screen.findByText('Marie Dupont');
    expect(api.post).toHaveBeenCalledWith(
      '/appointments/search',
      expect.objectContaining({ sort: 'startAt', dir: 'asc', page: 1 }),
    );
    expect(lastBody().from).toEqual(expect.any(String));

    fireEvent.click(screen.getByRole('button', { name: 'Durée' }));
    await waitFor(() => expect(lastBody()).toMatchObject({ sort: 'duration', dir: 'asc' }));
    fireEvent.click(screen.getByRole('button', { name: 'Durée' }));
    await waitFor(() => expect(lastBody()).toMatchObject({ sort: 'duration', dir: 'desc' }));
  });

  it('filters by status and patient in the body, and resets to the appointments to come', async () => {
    renderAgenda('/appointments?view=list');
    await screen.findByText('Marie Dupont');
    const getCalls = vi.mocked(api.get).mock.calls.length;

    fireEvent.click(screen.getByRole('button', { name: 'Filtrer la colonne Statut' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Confirmé' }));
    await waitFor(() => expect(lastBody()).toMatchObject({ statuses: ['CONFIRMED'] }));

    fireEvent.click(screen.getByRole('button', { name: 'Filtrer la colonne Type' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Suivi 45 min' }));
    await waitFor(() => expect(lastBody()).toMatchObject({ formulas: ['Suivi 45 min'] }));

    fireEvent.click(screen.getByRole('button', { name: 'Filtrer la colonne Patient' }));
    fireEvent.change(screen.getByLabelText('Patient contient'), { target: { value: 'dupont' } });
    await waitFor(() => expect(lastBody()).toMatchObject({ patient: 'dupont' }));
    // A patient's name never goes in a URL
    expect(JSON.stringify(vi.mocked(api.get).mock.calls.slice(getCalls))).not.toContain('dupont');

    fireEvent.click(screen.getAllByRole('button', { name: 'Réinitialiser les filtres' })[0]);
    await waitFor(() => expect(lastBody()).not.toHaveProperty('patient'));
    expect(lastBody()).not.toHaveProperty('statuses');
    expect(lastBody()).not.toHaveProperty('formulas');
    expect(lastBody().from).toEqual(expect.any(String));
  });
});
