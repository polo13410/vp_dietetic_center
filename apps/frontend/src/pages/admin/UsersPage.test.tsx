import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import api from '../../lib/api';
import { useAuthStore } from '../../stores/authStore';
import { renderWithProviders } from '../../test/patient-fixtures';

import UsersPage from './UsersPage';

vi.mock('../../lib/api', () => ({ default: { get: vi.fn(), patch: vi.fn() } }));

const user = (id: string, firstName: string, lastName: string, role: string, extra = {}) => ({
  id,
  email: `${firstName.toLowerCase()}@example.fr`,
  firstName,
  lastName,
  role,
  isActive: true,
  twoFactorEnabledAt: '2026-11-01T00:00:00.000Z',
  ...extra,
});

describe('UsersPage', () => {
  beforeEach(() => {
    useAuthStore.setState({
      user: { id: 'admin', email: 'admin@example.fr', firstName: 'Ada', lastName: 'Min', role: 'ADMIN' as never },
      isAuthenticated: false,
    });
    vi.mocked(api.get).mockResolvedValue({
      data: [
        user('u1', 'Valérie', 'Pera', 'PRATICIENNE'),
        user('u2', 'Sophie', 'Arnaud', 'ASSISTANTE', { isActive: false }),
        user('u3', 'Ada', 'Min', 'ADMIN', { twoFactorEnabledAt: null }),
      ],
    });
  });
  afterEach(() => useAuthStore.setState({ user: null, isAuthenticated: false }));

  const names = () =>
    screen
      .getAllByRole('row')
      .slice(1)
      .map((row) => within(row).getAllByRole('cell')[0].textContent);

  it('lists the accounts by name, then sorts by a column', async () => {
    renderWithProviders(<UsersPage />);
    await screen.findByText('Valérie Pera');
    expect(names()).toEqual(['SASophie Arnaud', 'AMAda Min', 'VPValérie Pera']);
    fireEvent.click(screen.getByRole('button', { name: 'Rôle' }));
    expect(names()[0]).toBe('AMAda Min');
    expect(screen.getByRole('columnheader', { name: /Rôle/ })).toHaveAttribute('aria-sort', 'ascending');
  });

  it('filters by status and two-step verification, then resets', async () => {
    renderWithProviders(<UsersPage />);
    await screen.findByText('Valérie Pera');
    fireEvent.click(screen.getByRole('button', { name: 'Filtrer la colonne Statut' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Actif' }));
    expect(names()).toEqual(['AMAda Min', 'VPValérie Pera']);
    fireEvent.click(screen.getByRole('button', { name: 'Filtrer la colonne Double authentification' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'À configurer' }));
    expect(names()).toEqual(['AMAda Min']);
    expect(screen.getByRole('status')).toHaveTextContent('2 filtres actifs · 1 ligne');
    fireEvent.click(screen.getByRole('button', { name: 'Réinitialiser les filtres' }));
    expect(names()).toHaveLength(3);
  });
});
