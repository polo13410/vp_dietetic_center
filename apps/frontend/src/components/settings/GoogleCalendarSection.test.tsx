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
  calendarId: null,
  canChooseCalendar: false,
  pendingCount: 0,
};
const on: GoogleCalendarStatusDto = { ...off, connected: true, googleEmail: 'valerie@gmail.com', calendarId: 'primary' };
const calendars = [
  { id: 'primary', name: 'Valérie', primary: true, color: null },
  { id: 'cabinet@group.calendar.google.com', name: 'Cabinet', primary: false, color: '#16a765' },
];

function renderSection(status: Partial<GoogleCalendarStatusDto>) {
  api.get.mockImplementation(async (url: string) => ({
    data: url === '/me/google-calendar/calendars' ? calendars : { ...off, ...status },
  }));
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
      scope:
        'openid email https://www.googleapis.com/auth/calendar.events ' +
        'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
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

  it('lets her pick the calendar of her appointments', async () => {
    renderSection({ ...on, canChooseCalendar: true });
    const select = await screen.findByLabelText(/Agenda des rendez-vous/);
    await waitFor(() => expect(screen.getByRole('option', { name: 'Cabinet' })).toBeInTheDocument());
    expect(select).toHaveValue('primary');
    expect(screen.getByRole('option', { name: 'Valérie (principal)' })).toBeInTheDocument();

    const changed = { ...on, canChooseCalendar: true, calendarId: 'cabinet@group.calendar.google.com' };
    api.patch.mockResolvedValue({ data: changed });
    api.post.mockResolvedValue({ data: { sent: 4, pending: 0 } });
    // The status read again after the sync is the saved one
    api.get.mockImplementation(async (url: string) => ({ data: url === '/me/google-calendar/calendars' ? calendars : changed }));
    fireEvent.change(select, { target: { value: 'cabinet@group.calendar.google.com' } });
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith('/me/google-calendar', { calendarId: 'cabinet@group.calendar.google.com' }),
    );
    // Her upcoming events move there right away (no background job)
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/me/google-calendar/sync', undefined, { params: { only: 'pending' } }),
    );
    await waitFor(() => expect(toast).toHaveBeenCalledWith({ title: 'Agenda changé' }));
    await waitFor(() => expect(select).toHaveValue('cabinet@group.calendar.google.com'));
  });

  it('asks for the list of her calendars when it was not given yet', async () => {
    renderSection(on);
    fireEvent.click(await screen.findByRole('button', { name: 'Choisir un autre agenda' }));
    expect(google.open).toHaveBeenCalled();
    expect(screen.queryByLabelText(/Agenda des rendez-vous/)).not.toBeInTheDocument();
    expect(api.get).not.toHaveBeenCalledWith('/me/google-calendar/calendars');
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
    expect(api.post).toHaveBeenCalledWith('/me/google-calendar/sync', undefined, {});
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
