import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useAuthStore } from '../../stores/authStore';
import { renderWithProviders } from '../../test/patient-fixtures';

import { SignalsBanner } from './SignalsBanner';

const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../../lib/api', () => ({ default: api, api }));

function renderAs(role: string, count: number) {
  useAuthStore.setState({
    user: { id: 'u1', email: 'a@b.fr', firstName: 'Valérie', lastName: 'Admin', role: role as never },
    isAuthenticated: true,
  });
  api.get.mockResolvedValue({ data: count });
  renderWithProviders(<SignalsBanner />);
}

describe('SignalsBanner', () => {
  beforeEach(() => api.get.mockReset());

  it('tells an admin how many signals to check, with a link to the journal', async () => {
    renderAs('ADMIN', 2);
    expect(await screen.findByText('2 signaux à vérifier')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voir' })).toHaveAttribute('href', '/admin/audit');
    expect(api.get).toHaveBeenCalledWith('/audit-logs/signals/count');
  });

  it('uses the singular for one signal', async () => {
    renderAs('ADMIN', 1);
    expect(await screen.findByText('1 signal à vérifier')).toBeInTheDocument();
  });

  it('renders nothing without signals', async () => {
    renderAs('ADMIN', 0);
    await vi.waitFor(() => expect(api.get).toHaveBeenCalled());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not query for a non-admin', () => {
    renderAs('PRATICIENNE', 3);
    expect(api.get).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
