import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import api from '../../lib/api';
import { renderWithProviders } from '../../test/patient-fixtures';

import PatientsListPage from './PatientsListPage';

vi.mock('../../lib/api', () => ({ default: { get: vi.fn(), post: vi.fn(), patch: vi.fn() } }));

const patient = (id: string, lastName: string) => ({
  id,
  practitionerId: 'u1',
  firstName: 'Marie',
  lastName,
  dateOfBirth: '1980-05-01',
  phone: '06 12 34 56 78',
  archivedAt: null,
  lastAppointmentAt: null,
  bmi: null,
});

const lastBody = () => vi.mocked(api.post).mock.calls.at(-1)![1] as Record<string, unknown>;

describe('PatientsListPage', () => {
  beforeEach(() => {
    vi.mocked(api.post).mockReset();
    vi.mocked(api.get).mockReset();
    vi.mocked(api.post).mockResolvedValue({
      data: { data: [patient('p1', 'Dupont'), patient('p2', 'Martin')], meta: { total: 2, page: 1, limit: 20, totalPages: 1 } },
    });
  });

  it('lists her patients by name, then sorts by a column', async () => {
    renderWithProviders(<PatientsListPage />, '/patients');
    await screen.findByText('Dupont Marie');
    expect(lastBody()).toMatchObject({ sort: 'name', dir: 'asc', page: 1, archived: false });
    expect(screen.getByRole('columnheader', { name: /Nom/ })).toHaveAttribute('aria-sort', 'ascending');

    fireEvent.click(screen.getByRole('button', { name: 'Âge' }));
    await waitFor(() => expect(lastBody()).toMatchObject({ sort: 'age', dir: 'asc' }));
    expect(screen.getByRole('columnheader', { name: /Âge/ })).toHaveAttribute('aria-sort', 'ascending');
  });

  it('sends a name filter in the body, never in a URL, and resets the filters', async () => {
    renderWithProviders(<PatientsListPage />, '/patients');
    await screen.findByText('Dupont Marie');
    fireEvent.click(screen.getByRole('button', { name: 'Filtrer la colonne Nom' }));
    fireEvent.change(screen.getByLabelText('Nom contient'), { target: { value: 'dup' } });

    await waitFor(() => expect(lastBody()).toMatchObject({ name: 'dup' }));
    expect(api.get).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('1 filtre actif');

    fireEvent.click(within(screen.getByRole('status')).getByRole('button', { name: 'Réinitialiser les filtres' }));
    await waitFor(() => expect(lastBody()).not.toHaveProperty('name'));
  });

  it('says when no patient matches the filters', async () => {
    renderWithProviders(<PatientsListPage />, '/patients');
    await screen.findByText('Dupont Marie');
    vi.mocked(api.post).mockResolvedValue({ data: { data: [], meta: { total: 0, page: 1, limit: 20, totalPages: 0 } } });
    fireEvent.click(screen.getByRole('button', { name: 'Filtrer la colonne Âge' }));
    fireEvent.change(screen.getByLabelText('De (ans)'), { target: { value: '90' } });
    expect(await screen.findByText('Aucune ligne ne correspond à ces filtres.')).toBeInTheDocument();
    expect(lastBody()).toMatchObject({ ageMin: 90 });
  });
});
