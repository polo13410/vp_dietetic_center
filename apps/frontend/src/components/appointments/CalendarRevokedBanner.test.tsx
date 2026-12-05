import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useAuthStore } from '../../stores/authStore';

import { CalendarRevokedBanner } from './CalendarRevokedBanner';

const api = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('../../lib/api', () => ({ default: api, api }));

const status = { enabled: true, connected: true, googleEmail: 'v@gmail.com', inviteByDefault: true, revoked: false };

function renderBanner(role: string, revoked: boolean) {
  useAuthStore.setState({
    user: { id: 'u1', email: 'v@gmail.com', firstName: 'Valérie', lastName: 'Dupont', role: role as never },
    isAuthenticated: true,
  });
  api.get.mockResolvedValue({ data: { ...status, revoked } });
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <CalendarRevokedBanner />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('CalendarRevokedBanner', () => {
  beforeEach(() => vi.clearAllMocks());

  it('asks her to connect her calendar again once the access was withdrawn', async () => {
    renderBanner('PRATICIENNE', true);
    expect(await screen.findByRole('alert')).toHaveTextContent('L’accès à votre Google Agenda a été retiré');
    expect(screen.getByRole('link', { name: 'Reconnectez-le dans les Paramètres' })).toHaveAttribute('href', '/settings');
  });

  it('says nothing while it works', async () => {
    renderBanner('PRATICIENNE', false);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/me/google-calendar'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('is not asked for an assistant', () => {
    renderBanner('ASSISTANTE', true);
    expect(api.get).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
