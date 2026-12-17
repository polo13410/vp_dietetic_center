import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { GoogleMailStatusDto } from '@vp/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GoogleMailSection } from './GoogleMailSection';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock('../../lib/api', () => ({ default: api, api }));

const google = vi.hoisted(() => ({ options: undefined as undefined | Record<string, any>, open: vi.fn() }));
vi.mock('@react-oauth/google', () => ({
  useGoogleLogin: (options: Record<string, any>) => {
    google.options = options;
    return google.open;
  },
}));

const toast = vi.hoisted(() => vi.fn());
vi.mock('../ui/toaster', () => ({ toast }));

const off: GoogleMailStatusDto = { enabled: true, connected: false, googleEmail: null, revoked: false };
const on: GoogleMailStatusDto = { ...off, connected: true, googleEmail: 'valerie@gmail.com' };

function renderSection(status: Partial<GoogleMailStatusDto>) {
  api.get.mockResolvedValue({ data: { ...off, ...status } });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <GoogleMailSection email="valerie@gmail.com" />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'client.apps.googleusercontent.com');
});

afterEach(() => vi.unstubAllEnvs());

describe('GoogleMailSection', () => {
  it('is hidden when the sending is off', async () => {
    const { container } = renderSection({ enabled: false });
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/me/google-mail'));
    expect(container).toBeEmptyDOMElement();
  });

  it('asks Google for the sending only, then sends the code', async () => {
    renderSection({});
    fireEvent.click(await screen.findByRole('button', { name: 'Connecter Gmail' }));
    expect(google.open).toHaveBeenCalled();
    expect(google.options).toMatchObject({
      flow: 'auth-code',
      scope: 'openid email https://www.googleapis.com/auth/gmail.send',
      hint: 'valerie@gmail.com',
    });
    api.post.mockResolvedValue({ data: on });
    google.options!.onSuccess({ code: 'code-1' });
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/me/google-mail/connect', { code: 'code-1' }));
    expect(await screen.findByText('valerie@gmail.com')).toBeInTheDocument();
    expect(toast).toHaveBeenCalledWith({ title: 'Gmail connecté' });
  });

  it('disconnects after a confirmation', async () => {
    renderSection(on);
    fireEvent.click(await screen.findByRole('button', { name: 'Déconnecter Gmail' }));
    api.delete.mockResolvedValue({ data: off });
    fireEvent.click(await screen.findByRole('button', { name: 'Déconnecter' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/me/google-mail'));
    expect(await screen.findByRole('button', { name: 'Connecter Gmail' })).toBeInTheDocument();
  });

  it('asks to connect again when Google withdrew the access', async () => {
    renderSection({ ...on, revoked: true });
    expect(await screen.findByRole('alert')).toHaveTextContent('reconnectez');
    expect(screen.getByRole('button', { name: 'Reconnecter Gmail' })).toBeInTheDocument();
  });
});
