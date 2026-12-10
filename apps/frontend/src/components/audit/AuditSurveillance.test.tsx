import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuditStats, SecuritySignal } from '../../lib/audit';
import { useAuthStore } from '../../stores/authStore';

import { AuditSurveillance } from './AuditSurveillance';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('../../lib/api', () => ({ default: api, api }));

const claire = { id: 'u2', firstName: 'Claire', lastName: 'Martin' };
const signal = (s: Partial<SecuritySignal>): SecuritySignal => ({
  key: 'k',
  rule: 'volume',
  level: 'high',
  userId: 'u2',
  at: '2026-12-09T14:20:00Z',
  acknowledged: false,
  user: claire,
  ...s,
});

const SIGNALS = [
  signal({ key: 'volume:u2:1', value: 42, usual: 6 }),
  // 23 h 10 in Paris on the 8th
  signal({ key: 'new_device:u2:dev', rule: 'new_device', level: 'review', at: '2026-12-08T22:10:00Z', detail: 'Firefox · Linux' }),
  signal({ key: 'new_network:u2:net', rule: 'new_network', level: 'info', detail: '88.1.2.0/24' }),
  signal({ key: 'off_hours:u2:x', rule: 'off_hours', level: 'info', usual: 1.5, detail: '3 h', acknowledged: true }),
];

const total = (value: number, delta: number | null) => ({ value, previous: 0, delta });
const STATS: AuditStats = {
  period: { from: '2026-11-11', to: '2026-12-10', previousFrom: '2026-10-12', previousTo: '2026-11-10' },
  totals: {
    accesses: total(120, 20),
    patients: total(14, null),
    exports: total(3, -50),
    logins: total(30, 0),
    failedLogins: total(2, null),
  },
  perDay: [{ day: '2026-12-09', counts: { READ: 40, EXPORT: 2 } }],
  heatmap: Array.from({ length: 168 }, (_, i) => (i === 9 ? 12 : 0)),
  users: [
    {
      id: 'u2',
      name: 'Claire Martin',
      accesses: 80,
      patients: 12,
      lastLogin: '2026-12-09T08:00:00Z',
      networks: [{ network: '88.1.2.0/24', ips: ['88.1.2.3'], accesses: 80 }],
      devices: [{ id: 'dev', label: 'Firefox · Linux', accesses: 80, firstSeen: '2026-12-01T08:00:00Z', lastSeen: '2026-12-09T08:00:00Z' }],
    },
  ],
  networks: [
    {
      network: '90.2.0.0/24',
      ips: ['90.2.0.7', '90.2.0.9'],
      users: [{ id: 'u2', name: 'Claire Martin' }],
      accesses: 40,
      firstSeen: '2026-12-01T08:00:00Z',
      lastSeen: '2026-12-09T08:00:00Z',
      isNew: true,
    },
  ],
  topPatients: [{ ref: '#1a2b3c4d', patientId: '1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d', accesses: 7, users: 2 }],
};

const EMPTY: AuditStats = {
  ...STATS,
  totals: { accesses: total(0, null), patients: total(0, null), exports: total(0, null), logins: total(0, null), failedLogins: total(0, null) },
  perDay: [],
  heatmap: Array(168).fill(0),
  users: [],
  networks: [],
  topPatients: [],
};

/** Every day of the asked period, as the API gives them, with the fixture's counts where it has some. */
function withDays(stats: AuditStats, { from, to }: { from: string; to: string }): AuditStats {
  const perDay: AuditStats['perDay'] = [];
  for (let d = new Date(`${from}T12:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
    const day = d.toISOString().slice(0, 10);
    perDay.push(stats.perDay.find((p) => p.day === day) ?? { day, counts: {} });
  }
  return { ...stats, perDay };
}

function serve(stats: AuditStats, signals: SecuritySignal[] | null) {
  api.get.mockImplementation(async (url: string, config?: { params: { from: string; to: string } }) => {
    if (url === '/audit-logs/stats') return { data: stats.perDay.length ? withDays(stats, config!.params) : stats };
    if (url === '/audit-logs/signals') return signals ? { data: signals } : Promise.reject(new Error('down'));
    if (url === '/audit-logs/signals/history') return { data: { data: [], meta: { total: 0, page: 1, totalPages: 0 } } };
    if (url === '/users') return { data: [] };
    throw new Error(`unexpected GET ${url}`);
  });
}

function renderTab({ stats = STATS, signals = SIGNALS as SecuritySignal[] | null, me = 'u1' } = {}) {
  useAuthStore.setState({
    user: { id: me, email: 'a@b.fr', firstName: 'Valérie', lastName: 'Admin', role: 'ADMIN' as never },
    isAuthenticated: true,
  });
  serve(stats, signals);
  const openJournal = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AuditSurveillance openJournal={openJournal} />
    </QueryClientProvider>,
  );
  return { openJournal, user: userEvent.setup() };
}

const statsCalls = () => api.get.mock.calls.filter(([url]) => url === '/audit-logs/stats').map(([, config]) => config.params);

describe('AuditSurveillance', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Only the clock: React Query and user-event keep real timers
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('asks the stats of the last 30 days, then of the chosen period', async () => {
    const { user } = renderTab();
    await waitFor(() => expect(statsCalls()).toContainEqual({ from: '2026-11-11', to: '2026-12-10' }));

    await user.click(screen.getByRole('button', { name: '7 j' }));
    await waitFor(() => expect(statsCalls()).toContainEqual({ from: '2026-12-04', to: '2026-12-10' }));
    await user.click(screen.getByRole('button', { name: '90 j' }));
    await waitFor(() => expect(statsCalls()).toContainEqual({ from: '2026-09-12', to: '2026-12-10' }));

    await user.click(screen.getByRole('button', { name: 'Dates' }));
    const from = screen.getByLabelText('Du');
    await user.clear(from);
    await user.type(from, '01/11/2026');
    await user.tab();
    await waitFor(() => expect(statsCalls()).toContainEqual({ from: '2026-11-01', to: '2026-12-10' }));
  });

  it('asks the 2FA code to acknowledge a signal to review, and keeps the dialog open on a wrong code', async () => {
    const { user } = renderTab();
    const card = (await screen.findByText(/nouvel appareil/i)).closest('li')!;
    await user.click(within(card).getByRole('button', { name: 'C’est moi' }));

    const dialog = await screen.findByRole('dialog');
    api.post.mockRejectedValueOnce({ response: { status: 401, data: { message: 'Code incorrect.' } } });
    await user.type(within(dialog).getByLabelText(/code/i), '123456');
    await user.click(within(dialog).getByRole('button', { name: 'Valider' }));

    expect(api.post).toHaveBeenCalledWith('/audit-logs/signals/ack', { key: 'new_device:u2:dev', code: '123456' });
    expect(await within(dialog).findByText('Code incorrect.')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('acknowledges an info without a code; infos and acknowledged signals start folded', async () => {
    const { user } = renderTab();
    await screen.findByText(/nouvel appareil/i);
    expect(screen.queryByText(/nouveau réseau/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/inhabituelle/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /infos et signaux acquittés/i }));
    const card = screen.getByText(/nouveau réseau/i).closest('li')!;
    api.post.mockResolvedValueOnce({ data: undefined });
    await user.click(within(card).getByRole('button', { name: 'C’est moi' }));

    expect(api.post).toHaveBeenCalledWith('/audit-logs/signals/ack', { key: 'new_network:u2:net' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('cuts the sessions after a confirmation', async () => {
    const { user } = renderTab();
    const card = (await screen.findByText(/dossiers ouverts/i)).closest('li')!;
    await user.click(within(card).getByRole('button', { name: 'Déconnecter ses sessions' }));

    const dialog = await screen.findByRole('dialog');
    expect(api.post).not.toHaveBeenCalled();
    api.post.mockResolvedValueOnce({ data: { id: 'u2' } });
    await user.click(within(dialog).getByRole('button', { name: 'Déconnecter' }));
    expect(api.post).toHaveBeenCalledWith('/users/u2/revoke-sessions');
  });

  it('warns the admin that cutting her own sessions signs her out', async () => {
    const { user } = renderTab({ me: 'u2' });
    const card = (await screen.findByText(/dossiers ouverts/i)).closest('li')!;
    await user.click(within(card).getByRole('button', { name: 'Déconnecter ses sessions' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('vous devrez vous reconnecter');
  });

  it('narrows the whole dashboard to a day, a user or a network, then opens the journal on that scope', async () => {
    const { user, openJournal } = renderTab();
    await screen.findByText('#1a2b3c4d');

    await user.click(screen.getByRole('button', { name: 'Filtrer sur Claire Martin' }));
    await waitFor(() => expect(statsCalls()).toContainEqual({ from: '2026-11-11', to: '2026-12-10', userId: 'u2' }));
    await user.click(screen.getByRole('button', { name: 'Filtrer sur le réseau 90.2.0.0/24' }));
    await waitFor(() =>
      expect(statsCalls()).toContainEqual({ from: '2026-11-11', to: '2026-12-10', userId: 'u2', network: '90.2.0.0/24' }),
    );
    // The day narrows the figures; the timeline keeps the period
    await user.click(screen.getByRole('button', { name: /accès du 9 décembre/ }));
    await waitFor(() =>
      expect(statsCalls()).toContainEqual({ from: '2026-12-09', to: '2026-12-09', userId: 'u2', network: '90.2.0.0/24' }),
    );
    const filters = screen.getByRole('list', { name: 'Filtres' });
    expect(filters).toHaveTextContent('Jour9 décembre');
    expect(filters).toHaveTextContent('UtilisateurClaire Martin');

    await user.click(within(filters.parentElement!).getByRole('button', { name: /Voir dans le journal/ }));
    expect(openJournal).toHaveBeenLastCalledWith({
      createdAt: { type: 'date', from: '2026-12-09', to: '2026-12-09' },
      user: { type: 'enum', values: ['u2'] },
      ipAddress: { type: 'enum', values: ['90.2.0.7', '90.2.0.9'] },
    });
    await user.click(screen.getByRole('button', { name: 'Voir les accès au dossier #1a2b3c4d' }));
    expect(openJournal).toHaveBeenLastCalledWith(
      expect.objectContaining({ patientId: { type: 'text', value: '1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d' } }),
    );

    await user.click(screen.getByRole('button', { name: 'Retirer le filtre utilisateur Claire Martin' }));
    expect(filters).not.toHaveTextContent('Claire Martin');
    await user.click(screen.getByRole('button', { name: 'Tout effacer' }));
    expect(screen.queryByRole('button', { name: 'Tout effacer' })).not.toBeInTheDocument();
  });

  it('opens the journal on the entries a figure counts', async () => {
    const { user, openJournal } = renderTab();
    await user.click(await screen.findByRole('button', { name: /Codes refusés/ }));
    expect(openJournal).toHaveBeenLastCalledWith({
      createdAt: { type: 'date', from: '2026-11-11', to: '2026-12-10' },
      action: { type: 'enum', values: ['LOGIN_FAILED'] },
    });
  });

  it('ends the hours on the period’s last day: dates up to 7 days, weekdays on average beyond', async () => {
    const { user } = renderTab();
    // 30 days: the Monday 9 h cell (12 accesses over 4 Mondays)
    expect(await screen.findByRole('img', { name: 'les lundis 9 h : 3 accès en moyenne' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '7 j' }));
    // 7 days: Monday is the 7th; today, the 10th, is the last row
    expect(await screen.findByRole('button', { name: 'lundi 7 décembre 9 h : 12 accès' })).toBeInTheDocument();
  });

  it('shows the previous figure when no change can be computed', async () => {
    renderTab();
    const tile = (await screen.findByText('Dossiers distincts')).closest('button')!;
    expect(tile).toHaveTextContent('0vs les 30 jours précédents');
    expect((await screen.findByText('Accès')).closest('button')!).toHaveTextContent('+20 %');
  });

  it('shows empty states for an empty period', async () => {
    renderTab({ stats: EMPTY, signals: [] });
    expect(await screen.findByText(/rien à vérifier/i)).toBeInTheDocument();
    expect(await screen.findByText('Aucun accès sur cette période')).toBeInTheDocument();
    expect(screen.getByText('Aucun dossier consulté sur cette période')).toBeInTheDocument();
  });

  it('never says « rien à vérifier » when the signals cannot be read', async () => {
    renderTab({ signals: null });
    expect(await screen.findByText('Les signaux n’ont pas pu être chargés. Réessayez.')).toBeInTheDocument();
    expect(screen.queryByText(/rien à vérifier/i)).not.toBeInTheDocument();
  });
});
