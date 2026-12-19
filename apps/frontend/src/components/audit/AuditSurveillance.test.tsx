import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ChartData, ChartSourceInfo, ChartTile } from '@vp/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuditStats, SecuritySignal } from '../../lib/audit';
import AuditPage from '../../pages/admin/AuditPage';
import { useAuthStore } from '../../stores/authStore';
import { renderWithProviders } from '../../test/patient-fixtures';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn() }));
vi.mock('../../lib/api', () => ({ default: api, api }));

const CLAIRE = '2c9d4e6f-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const claire = { id: CLAIRE, firstName: 'Claire', lastName: 'Martin' };
const PAULINE = '7b0e3c1a-2f4d-4e5a-8b6c-9d0e1f2a3b4c';
const signal = (s: Partial<SecuritySignal>): SecuritySignal => ({
  key: 'k',
  rule: 'volume',
  level: 'high',
  userId: CLAIRE,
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
      id: CLAIRE,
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
      users: [{ id: CLAIRE, name: 'Claire Martin' }],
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

const PATIENT = '1a2b3c4d-5e6f-7a8b-9c0d-1e2f3a4b5c6d';
const INFO: ChartSourceInfo = {
  label: 'Journal d’accès',
  metrics: [
    { key: 'accesses', label: 'Accès' },
    { key: 'patients', label: 'Dossiers distincts' },
  ],
  dimensions: [
    { key: 'user', label: 'Utilisateur', filter: 'userIds' },
    { key: 'action', label: 'Action', filter: 'actions' },
    { key: 'patient', label: 'Dossier', filter: 'patientRef' },
  ],
};

/** The engine's answer, from the fixture's stats: per day by action, or the files ranked */
function chartOf(stats: AuditStats, params: Record<string, string>): ChartData {
  const [from, to] = params.range.split('..');
  if (params.x === 'patient') {
    // Sign-ins are about no file
    const buckets = [...stats.topPatients.map((p) => ({ key: p.patientId as string | null, label: p.ref, total: p.accesses })), { key: null, label: 'Non renseigné', total: 5 }];
    return { range: { from, to }, buckets, series: [], total: buckets.reduce((a, b) => a + b.total, 0) };
  }
  const days = withDays(stats, { from, to }).perDay;
  const actions = ['READ', 'EXPORT'] as const;
  return {
    range: { from, to },
    buckets: days.map((d) => ({ key: d.day, label: d.day, total: (d.counts.READ ?? 0) + (d.counts.EXPORT ?? 0) })),
    series: stats.perDay.length
      ? actions.map((a) => ({ key: a, label: a === 'READ' ? 'Consultation' : 'Export', total: 0, values: days.map((d) => d.counts[a] ?? 0) }))
      : [],
    total: days.reduce((sum, d) => sum + (d.counts.READ ?? 0) + (d.counts.EXPORT ?? 0), 0),
  };
}

/** Every day of the asked period, as the API gives them, with the fixture's counts where it has some. */
function withDays(stats: AuditStats, { from, to }: { from: string; to: string }): AuditStats {
  const perDay: AuditStats['perDay'] = [];
  for (let d = new Date(`${from}T12:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) {
    const day = d.toISOString().slice(0, 10);
    perDay.push(stats.perDay.find((p) => p.day === day) ?? { day, counts: {} });
  }
  return { ...stats, perDay };
}

function serve(stats: AuditStats, signals: SecuritySignal[] | null, tiles?: { id: string; chart: ChartTile }[]) {
  api.get.mockImplementation(async (url: string, config?: { params: { from: string; to: string } & Record<string, string> }) => {
    if (url === '/charts/sources/audit') return { data: INFO };
    if (url === '/charts/aggregate') return { data: chartOf(stats, config!.params) };
    if (url === '/me' && tiles)
      return { data: { id: 'u1', role: 'ADMIN', ui: { layouts: { audit: { blocks: tiles.map((t) => ({ ...t, size: 'M', hidden: false })) } } } } };
    if (url === '/audit-logs/stats') return { data: stats.perDay.length ? withDays(stats, config!.params) : stats };
    if (url === '/audit-logs/signals') return signals ? { data: signals } : Promise.reject(new Error('down'));
    if (url === '/audit-logs/signals/history') return { data: { data: [], meta: { total: 0, page: 1, totalPages: 0 } } };
    // Pauline: a user of the practice with no entry over the period
    if (url === '/users') return { data: [claire, { id: PAULINE, firstName: 'Pauline', lastName: 'Roux' }] };
    if (url === '/audit-logs/ip-addresses') return { data: ['90.2.0.7', '90.2.0.9'] };
    if (url === '/audit-logs/devices') return { data: [] };
    if (url === '/audit-logs') return { data: { data: [], meta: { total: 0, page: 1, totalPages: 1 } } };
    throw new Error(`unexpected GET ${url}`);
  });
}

function renderTab({
  stats = STATS,
  signals = SIGNALS as SecuritySignal[] | null,
  me = 'u1',
  path = '/admin/audit',
  tiles = undefined as { id: string; chart: ChartTile }[] | undefined,
} = {}) {
  useAuthStore.setState({
    user: { id: me, email: 'a@b.fr', firstName: 'Valérie', lastName: 'Admin', role: 'ADMIN' as never },
    isAuthenticated: true,
  });
  serve(stats, signals, tiles);
  renderWithProviders(<AuditPage />, path);
  return { user: userEvent.setup() };
}

const paramsOf = (path: string) => api.get.mock.calls.filter(([url]) => url === path).map(([, config]) => config.params);
const statsCalls = () => paramsOf('/audit-logs/stats');
const chartCalls = () => paramsOf('/charts/aggregate');
/** The journal's last query, once it shows */
const journalQuery = async () => {
  await screen.findByRole('tab', { name: 'Journal', selected: true });
  await waitFor(() => expect(paramsOf('/audit-logs').length).toBeGreaterThan(0));
  return paramsOf('/audit-logs').at(-1);
};
/** Paris midnight of a day, as the journal sends it */
const startOf = (day: string) => new Date(`${day}T00:00:00`).toISOString();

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
    api.post.mockResolvedValueOnce({ data: { id: CLAIRE } });
    await user.click(within(dialog).getByRole('button', { name: 'Déconnecter' }));
    expect(api.post).toHaveBeenCalledWith(`/users/${CLAIRE}/revoke-sessions`);
  });

  it('warns the admin that cutting her own sessions signs her out', async () => {
    const { user } = renderTab({ me: CLAIRE });
    const card = (await screen.findByText(/dossiers ouverts/i)).closest('li')!;
    await user.click(within(card).getByRole('button', { name: 'Déconnecter ses sessions' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('vous devrez vous reconnecter');
  });

  it('narrows the whole dashboard to a day, a user or a network; the journal shows the same entries', async () => {
    const { user } = renderTab();
    await screen.findByText('#1a2b3c4d');
    const base = { from: '2026-11-11', to: '2026-12-10' };

    await user.click(screen.getByRole('button', { name: 'Filtrer sur Claire Martin' }));
    await waitFor(() => expect(statsCalls()).toContainEqual({ ...base, userIds: [CLAIRE] }));
    expect(screen.getByRole('button', { name: 'Filtrer sur Claire Martin' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Filtrer sur le réseau 90.2.0.0/24' }));
    await waitFor(() => expect(statsCalls()).toContainEqual({ ...base, userIds: [CLAIRE], ips: ['90.2.0.0/24'] }));
    // The day narrows the figures; the timeline keeps the period
    await user.click(screen.getByRole('button', { name: /^mercredi 9 décembre : 42 accès/ }));
    await waitFor(() =>
      expect(statsCalls()).toContainEqual({ from: '2026-12-09', to: '2026-12-09', userIds: [CLAIRE], ips: ['90.2.0.0/24'] }),
    );
    const filters = screen.getByRole('list', { name: 'Filtres' });
    expect(filters).toHaveTextContent('Jour9 décembre');
    expect(filters).toHaveTextContent('UtilisateurClaire Martin');
    expect(filters).toHaveTextContent('Adresse IP90.2.0.0/24');

    // The same filter, the day as instants
    await user.click(within(filters.parentElement!).getByRole('button', { name: /Voir dans le journal/ }));
    expect(await journalQuery()).toMatchObject({ userIds: [CLAIRE], ips: ['90.2.0.0/24'], from: startOf('2026-12-09') });

    await user.click(screen.getByRole('tab', { name: 'Surveillance' }));
    await user.click(await screen.findByRole('button', { name: 'Retirer le filtre utilisateur Claire Martin' }));
    expect(screen.getByRole('list', { name: 'Filtres' })).not.toHaveTextContent('Claire Martin');
    await user.click(screen.getByRole('button', { name: 'Tout effacer' }));
    expect(screen.queryByRole('button', { name: 'Tout effacer' })).not.toBeInTheDocument();
  });

  it('adds a value to a criterion on each click (OR), and takes it out on a second one', async () => {
    const { user } = renderTab();
    await user.click(await screen.findByRole('button', { name: 'Filtrer sur #1a2b3c4d' }));
    await waitFor(() =>
      expect(statsCalls().at(-1)).toMatchObject({ patientRef: PATIENT }),
    );
    await user.click(screen.getByRole('button', { name: 'Filtrer sur le réseau 90.2.0.0/24' }));
    await user.click(screen.getByRole('button', { name: '88.1.2.0/24' }));
    await waitFor(() => expect(statsCalls().at(-1)).toMatchObject({ ips: ['90.2.0.0/24', '88.1.2.0/24'] }));
    await user.click(screen.getByRole('button', { name: 'Filtrer sur le réseau 90.2.0.0/24' }));
    await waitFor(() => expect(statsCalls().at(-1)).toMatchObject({ ips: ['88.1.2.0/24'] }));
  });

  it('picks a user without any entry: her figures are asked, not hidden', async () => {
    const { user } = renderTab();
    await user.click(await screen.findByRole('button', { name: 'Utilisateur' }));
    await user.click(await screen.findByRole('checkbox', { name: 'Pauline Roux' }));
    await waitFor(() => expect(statsCalls().at(-1)).toEqual({ from: '2026-11-11', to: '2026-12-10', userIds: [PAULINE] }));
    expect(screen.getByRole('list', { name: 'Filtres' })).toHaveTextContent('UtilisateurPauline Roux');
  });

  it('filters on a typed address or network, not on a part of one', async () => {
    const { user } = renderTab();
    await user.click(await screen.findByRole('button', { name: 'Adresse IP' }));
    const field = screen.getByRole('searchbox');
    await user.type(field, '90.2.0');
    expect(screen.getByText(/Tapez une adresse/)).toBeInTheDocument();
    await user.type(field, '.0/16');
    await waitFor(() => expect(statsCalls().at(-1)).toMatchObject({ ips: ['90.2.0.0/16'] }));
    expect(screen.getByText('Filtré sur 90.2.0.0/16')).toBeInTheDocument();
    expect(statsCalls().some((p) => p.ips?.includes('90.2.0'))).toBe(false);
  });

  it('opens on the filters of the URL, and the journal on the entries a figure counts', async () => {
    const { user } = renderTab({ path: `/admin/audit?userIds=${CLAIRE}&from=2026-12-01&to=2026-12-10&ips=bad` });
    await waitFor(() => expect(statsCalls()).toContainEqual({ from: '2026-12-01', to: '2026-12-10', userIds: [CLAIRE] }));
    expect(screen.getByRole('button', { name: 'Dates' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(await screen.findByRole('button', { name: /Codes refusés/ }));
    expect(await journalQuery()).toMatchObject({ userIds: [CLAIRE], actions: ['LOGIN_FAILED'], from: startOf('2026-12-01') });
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
    // « Activité par jour » and « Dossiers les plus consultés »
    await waitFor(() => expect(screen.getAllByText('Aucune donnée sur cette période')).toHaveLength(2));
  });

  it('draws the default panels with the chart engine, on the page’s period', async () => {
    renderTab();
    expect(await screen.findByRole('button', { name: /^mercredi 9 décembre : 42 accès — Consultation 40, Export 2$/ })).toBeInTheDocument();
    await waitFor(() =>
      expect(chartCalls()).toEqual(
        expect.arrayContaining([
          { source: 'audit', metric: 'accesses', x: 'day', breakdown: 'action', range: '2026-11-11..2026-12-10' },
          { source: 'audit', metric: 'accesses', x: 'patient', range: '2026-11-11..2026-12-10' },
        ]),
      ),
    );
    expect(await screen.findByText('#1a2b3c4d')).toBeInTheDocument();
    expect(screen.queryByText('Non renseigné')).not.toBeInTheDocument();
  });

  it('shows her pinned charts on the page’s period; one its source no longer knows says why', async () => {
    const tile: ChartTile = { title: 'Accès par utilisateur', source: 'audit', metric: 'accesses', x: 'user', range: '7d' };
    const { user } = renderTab({
      tiles: [
        { id: 'chart:a1', chart: tile },
        { id: 'chart:b2', chart: { ...tile, title: 'Ancien graphique', metric: 'reasons' } },
      ],
    });
    const card = (await screen.findByRole('heading', { name: 'Accès par utilisateur' })).closest('section')!;
    // Pinned on 7 days, drawn on the page's 30: the period chosen at the top rules every chart
    await waitFor(() =>
      expect(chartCalls()).toContainEqual({ source: 'audit', metric: 'accesses', x: 'user', range: '2026-11-11..2026-12-10' }),
    );
    expect(chartCalls()).not.toContainEqual(expect.objectContaining({ range: '7d' }));
    const old = (await screen.findByRole('heading', { name: 'Ancien graphique' })).closest('section')!;
    expect(within(old).getByRole('alert')).toHaveTextContent('La mesure « reasons » n’existe pas.');

    // Changed in the editor, saved on her account
    // The account answers with what it saved
    api.patch.mockImplementation(async (_: string, body: { blocks: unknown }) => ({ data: { id: 'u1', role: 'ADMIN', ui: { layouts: { audit: { blocks: body.blocks } } } } }));
    await user.click(within(card).getByRole('button', { name: 'Modifier « Accès par utilisateur »' }));
    const dialog = await screen.findByRole('dialog');
    const title = within(dialog).getByLabelText('Titre');
    await user.clear(title);
    await user.type(title, 'Qui consulte');
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith('/me/preferences/layout', {
        tab: 'audit',
        blocks: expect.arrayContaining([{ id: 'chart:a1', size: 'M', hidden: false, chart: { ...tile, title: 'Qui consulte' } }]),
      }),
    );

    // Removed
    await user.click(await screen.findByRole('button', { name: 'Modifier « Ancien graphique »' }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: /Retirer du tableau de bord/ }));
    await waitFor(() => expect(api.patch.mock.calls.at(-1)![1].blocks.some((b: { id: string }) => b.id === 'chart:b2')).toBe(false));
  });

  it('never says « rien à vérifier » when the signals cannot be read', async () => {
    renderTab({ signals: null });
    expect(await screen.findByText('Les signaux n’ont pas pu être chargés. Réessayez.')).toBeInTheDocument();
    expect(screen.queryByText(/rien à vérifier/i)).not.toBeInTheDocument();
  });
});
