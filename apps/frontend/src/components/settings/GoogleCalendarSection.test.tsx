import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { GoogleCalendarStatusDto } from '@vp/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GoogleCalendarSection } from './GoogleCalendarSection';

const api = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), post: vi.fn(), delete: vi.fn() }));
vi.mock('../../lib/api', () => ({ default: api, api }));

/** Google's popup: the options it was opened with, and a way to answer as Google would. */
const google = vi.hoisted(() => ({
  options: undefined as undefined | Record<string, any>,
  open: vi.fn(),
}));
vi.mock('@react-oauth/google', () => ({
  useGoogleLogin: (options: Record<string, any>) => {
    google.options = options;
    return google.open;
  },
}));

const toast = vi.hoisted(() => vi.fn());
vi.mock('../ui/toaster', () => ({ toast }));

const off: GoogleCalendarStatusDto = {
  enabled: true,
  connected: false,
  googleEmail: null,
  inviteByDefault: true,
  revoked: false,
  colorId: null,
  pendingCount: 0,
};
const on: GoogleCalendarStatusDto = { ...off, connected: true, googleEmail: 'valerie@gmail.com' };

function renderSection(status: Partial<GoogleCalendarStatusDto>) {
  api.get.mockResolvedValue({ data: { ...off, ...status } });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <GoogleCalendarSection email="valerie@gmail.com" />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'client.apps.googleusercontent.com');
  google.options = undefined;
});

afterEach(() => vi.unstubAllEnvs());

describe('GoogleCalendarSection', () => {
  it('is hidden when the sync is off', async () => {
    const { container } = renderSection({ enabled: false });
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/me/google-calendar'));
    expect(container).toBeEmptyDOMElement();
  });

  it('is hidden without the OAuth client (local setup), without asking the API', () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '');
    const { container } = renderSection({});
    expect(container).toBeEmptyDOMElement();
    expect(api.get).not.toHaveBeenCalled();
  });

  it('asks Google for the calendar of the account she signs in with, then sends the code', async () => {
    renderSection({});
    fireEvent.click(await screen.findByRole('button', { name: 'Connecter mon Google Agenda' }));
    expect(google.open).toHaveBeenCalled();
    expect(google.options).toMatchObject({
      flow: 'auth-code',
      // Events of the calendars she owns only: no list of her calendars, they always go to her main one
      scope: 'openid email https://www.googleapis.com/auth/calendar.events.owned',
      hint: 'valerie@gmail.com',
    });
    // What is sent, what never is, and the warning screen of Google
    expect(screen.getByText(/jamais la note du rendez-vous/)).toBeInTheDocument();
    expect(screen.getByText(/Google n’a pas validé cette application/)).toBeInTheDocument();

    api.post.mockResolvedValue({ data: on });
    google.options!.onSuccess({ code: 'code-1' });
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/me/google-calendar/connect', { code: 'code-1' }));
    expect(await screen.findByText('valerie@gmail.com')).toBeInTheDocument();
    expect(toast).toHaveBeenCalledWith({ title: 'Google Agenda connecté' });
  });

  it("shows why the API refused the connection", async () => {
    renderSection({});
    await screen.findByRole('button', { name: 'Connecter mon Google Agenda' });
    api.post.mockRejectedValue({
      response: { data: { message: 'Choisissez le compte Google avec lequel vous vous connectez (valerie@gmail.com), pas perso@gmail.com.' } },
    });
    google.options!.onSuccess({ code: 'code-1' });
    expect(await screen.findByRole('alert')).toHaveTextContent('pas perso@gmail.com');
  });

  it('says when the popup was blocked, not when she closed it', async () => {
    renderSection({});
    await screen.findByRole('button', { name: 'Connecter mon Google Agenda' });
    google.options!.onNonOAuthError({ type: 'popup_closed' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    google.options!.onNonOAuthError({ type: 'popup_failed_to_open' });
    expect(await screen.findByRole('alert')).toHaveTextContent('Autorisez les fenêtres pop-up');
  });

  it('changes whether the patient is invited by default', async () => {
    renderSection(on);
    api.patch.mockResolvedValue({ data: { ...on, inviteByDefault: false } });
    const box = await screen.findByRole('checkbox', { name: /Inviter le patient par défaut/ });
    expect(box).toBeChecked();
    fireEvent.click(box);
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/me/google-calendar', { inviteByDefault: false }));
    await waitFor(() => expect(box).not.toBeChecked());
  });

  it('says her appointments go to her main calendar, so the invitation comes from her Gmail address', async () => {
    renderSection(on);
    expect(await screen.findByText(/agenda principal : l’invitation reçue par le patient vient/)).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('lets her pick the colour of her appointments among Google’s, named in French', async () => {
    renderSection(on);
    const group = await screen.findByRole('group', { name: 'Couleur des rendez-vous dans Google Agenda' });
    expect(group).toHaveAccessibleDescription(/à partir de maintenant/);
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(12);
    expect(screen.getByRole('radio', { name: 'Couleur de l’agenda' })).toBeChecked();

    api.patch.mockResolvedValue({ data: { ...on, colorId: '7' } });
    fireEvent.click(screen.getByRole('radio', { name: 'Paon' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith('/me/google-calendar', { colorId: '7' }));
    await waitFor(() => expect(screen.getByRole('radio', { name: 'Paon' })).toBeChecked());

    // Back to her calendar's own colour
    api.patch.mockResolvedValue({ data: { ...on, colorId: null } });
    fireEvent.click(screen.getByRole('radio', { name: 'Couleur de l’agenda' }));
    await waitFor(() => expect(api.patch).toHaveBeenLastCalledWith('/me/google-calendar', { colorId: null }));
    // Nothing is sent again to Google for a colour
    expect(api.post).not.toHaveBeenCalled();
  });

  it('says when the colour was not saved', async () => {
    renderSection({ ...on, colorId: '2' });
    expect(await screen.findByRole('radio', { name: 'Sauge' })).toBeChecked();
    api.patch.mockRejectedValue(new Error('Network Error'));
    fireEvent.click(screen.getByRole('radio', { name: 'Tomate' }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: "La couleur n'a pas été enregistrée. Réessayez.",
        variant: 'destructive',
      }),
    );
    expect(screen.getByRole('radio', { name: 'Sauge' })).toBeChecked();
  });

  it('sends what is not in her calendar yet and says how many', async () => {
    renderSection({ ...on, pendingCount: 2 });
    expect(await screen.findByText(/2 rendez-vous pas encore dans votre agenda/)).toBeInTheDocument();
    api.post.mockResolvedValue({ data: { sent: 3, pending: 1 } });
    fireEvent.click(screen.getByRole('button', { name: 'Synchroniser mes rendez-vous' }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith({
        title: '3 rendez-vous envoyés à Google Agenda',
        description:
          '1 rendez-vous pas encore envoyé : Google n’a pas répondu. Cliquez sur « Synchroniser mes rendez-vous » dans un moment.',
      }),
    );
    expect(api.post).toHaveBeenCalledWith('/me/google-calendar/sync');
  });

  it('disconnects after confirmation', async () => {
    renderSection(on);
    api.delete.mockResolvedValue({ data: off });
    fireEvent.click(await screen.findByRole('button', { name: 'Déconnecter Google Agenda' }));
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole('button', { name: 'Déconnecter' }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith('/me/google-calendar'));
    expect(await screen.findByRole('button', { name: 'Connecter mon Google Agenda' })).toBeInTheDocument();
  });

  it('asks to connect again when the access was withdrawn', async () => {
    renderSection({ ...on, revoked: true });
    expect(await screen.findByRole('alert')).toHaveTextContent('L’accès à votre Google Agenda a été retiré');
    expect(screen.getByRole('button', { name: 'Reconnecter mon Google Agenda' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
});
