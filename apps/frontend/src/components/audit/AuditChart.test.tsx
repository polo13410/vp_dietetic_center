import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ChartData, ChartSourceInfo } from '@vp/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import AuditPage from '../../pages/admin/AuditPage';
import { useAuthStore } from '../../stores/authStore';
import { renderWithProviders } from '../../test/patient-fixtures';

const api = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn() }));
vi.mock('../../lib/api', () => ({ default: api, api }));

const CLAIRE = '2c9d4e6f-1a2b-4c3d-8e9f-0a1b2c3d4e5f';
const IPS = ['88.1.2.3', '90.2.0.7', '2a01:cb15::1', '77.130.249.59'];

const INFO: ChartSourceInfo = {
  label: 'Journal d’accès',
  metrics: [
    { key: 'accesses', label: 'Accès' },
    { key: 'patients', label: 'Dossiers distincts' },
  ],
  dimensions: [
    { key: 'user', label: 'Utilisateur', filter: 'userIds' },
    { key: 'ip', label: 'Adresse IP', filter: 'ips' },
    { key: 'weekday', label: 'Jour de la semaine' },
  ],
};

/** Claire's four addresses over three days, or ranked */
const BY_DAY: ChartData = {
  range: { from: '2026-12-08', to: '2026-12-10' },
  buckets: [
    { key: '2026-12-08', label: '2026-12-08', total: 5 },
    { key: '2026-12-09', label: '2026-12-09', total: 0 },
    { key: '2026-12-10', label: '2026-12-10', total: 4 },
  ],
  series: IPS.map((ip, i) => ({ key: ip, label: ip, total: [4, 2, 2, 1][i], values: [[3, 0, 1], [2, 0, 0], [0, 0, 2], [0, 0, 1]][i] })),
  total: 9,
};
const BY_IP: ChartData = {
  range: BY_DAY.range,
  buckets: IPS.map((ip, i) => ({ key: ip, label: ip, total: [4, 2, 2, 1][i] })),
  series: [],
  total: 9,
};

function serve() {
  api.get.mockImplementation(async (url: string, config?: { params: Record<string, string> }) => {
    if (url === '/charts/sources/audit') return { data: INFO };
    if (url === '/charts/aggregate') {
      return { data: config!.params.x === 'ip' ? BY_IP : BY_DAY };
    }
    if (url === '/me') return { data: { id: 'u1', role: 'ADMIN', ui: {} } };
    if (url === '/users') return { data: [{ id: CLAIRE, firstName: 'Claire', lastName: 'Martin' }] };
    if (url === '/audit-logs/ip-addresses') return { data: IPS };
    if (url === '/audit-logs/devices') return { data: [] };
    if (url === '/audit-logs') return { data: { data: [], meta: { total: 0, page: 1, totalPages: 1 } } };
    throw new Error(`unexpected GET ${url}`);
  });
}

const chartCalls = () => api.get.mock.calls.filter(([url]) => url === '/charts/aggregate').map(([, c]) => c.params);
const journalCalls = () => api.get.mock.calls.filter(([url]) => url === '/audit-logs').map(([, c]) => c.params);

describe('AuditChart', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
    serve();
  });
  afterEach(() => vi.useRealTimers());

  it('stacks one user’s addresses per day, and a colour narrows the journal to that address', async () => {
    renderWithProviders(<AuditPage />, `/admin/audit?tab=journal&userIds=${CLAIRE}&by=ip`);
    const legend = await screen.findByRole('list', { name: 'Répartition' });
    expect(chartCalls().at(-1)).toEqual({ userIds: [CLAIRE], source: 'audit', metric: 'accesses', x: 'day', breakdown: 'ip', range: '30d' });

    // One column per day, the empty one included, each telling its addresses
    const columns = within(screen.getByRole('list', { name: /Accès par jour/ })).getAllByRole('listitem');
    expect(columns).toHaveLength(3);
    expect(columns[0]).toHaveAccessibleName('mardi 8 décembre : 5 accès — 88.1.2.3 3, 90.2.0.7 2');
    expect(columns[1]).toHaveAttribute('tabindex', '-1');
    expect(columns[2]).toHaveAccessibleName('jeudi 10 décembre : 4 accès — 88.1.2.3 1, 2a01:cb15::1 2, 77.130.249.59 1');

    await userEvent.click(within(legend).getByRole('button', { name: 'Filtrer sur 2a01:cb15::1' }));
    await waitFor(() => expect(journalCalls().at(-1)).toMatchObject({ userIds: [CLAIRE], ips: ['2a01:cb15::1'] }));
    expect(chartCalls().at(-1)).toMatchObject({ userIds: [CLAIRE], ips: ['2a01:cb15::1'], breakdown: 'ip' });
    expect(within(legend).getByRole('button', { name: 'Filtrer sur 2a01:cb15::1' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('ranks the user’s addresses on the X axis; one filters the journal', async () => {
    renderWithProviders(<AuditPage />, `/admin/audit?tab=journal&userIds=${CLAIRE}&x=ip&range=month`);
    const first = await screen.findByRole('button', { name: 'Filtrer sur 88.1.2.3' });
    expect(chartCalls().at(-1)).toMatchObject({ x: 'ip', range: 'month' });
    expect(chartCalls().at(-1)).not.toHaveProperty('breakdown');
    expect(screen.getByText('9 accès sur la période')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Période : Mois en cours' })).toBeInTheDocument();

    await userEvent.click(first);
    await waitFor(() => expect(journalCalls().at(-1)).toMatchObject({ ips: ['88.1.2.3'] }));
  });

  it('applies a preset period only with « Appliquer »', async () => {
    renderWithProviders(<AuditPage />, '/admin/audit?tab=journal');
    await userEvent.click(await screen.findByRole('button', { name: 'Période : 30 derniers jours' }));
    await userEvent.click(screen.getByRole('button', { name: 'Mois dernier' }));
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));
    expect(chartCalls().every((p) => p.range === '30d')).toBe(true);

    await userEvent.click(screen.getByRole('button', { name: 'Période : 30 derniers jours' }));
    await userEvent.click(screen.getByRole('button', { name: 'Mois dernier' }));
    await userEvent.click(screen.getByRole('button', { name: 'Appliquer' }));
    await waitFor(() => expect(chartCalls().at(-1)).toMatchObject({ range: 'last-month' }));
  });

  it('pins the chart on her Surveillance dashboard, its period kept relative', async () => {
    useAuthStore.setState({ user: { id: 'u1', email: 'a@b.fr', firstName: 'V', lastName: 'A', role: 'ADMIN' as never }, isAuthenticated: true });
    api.patch.mockResolvedValue({ data: { id: 'u1', role: 'ADMIN', ui: {} } });
    renderWithProviders(<AuditPage />, '/admin/audit?tab=journal&by=ip');
    await screen.findByRole('list', { name: 'Répartition' });
    await userEvent.click(screen.getByRole('button', { name: 'Épingler au tableau de bord' }));
    await waitFor(() => expect(api.patch).toHaveBeenCalled(), { timeout: 2000 });
    const [url, body] = api.patch.mock.calls[0];
    expect(url).toBe('/me/preferences/layout');
    expect(body.tab).toBe('audit');
    expect(body.blocks.at(-1)).toEqual({
      id: expect.stringMatching(/^chart:[a-z0-9]+$/),
      size: 'L',
      hidden: false,
      chart: { title: 'Accès par jour, par adresse ip', source: 'audit', metric: 'accesses', x: 'day', breakdown: 'ip', range: '30d' },
    });
    // The app's panels stay where they were
    expect(body.blocks[0]).toMatchObject({ id: 'activity' });
  });

  it('explains a chart it cannot draw instead of breaking', async () => {
    renderWithProviders(<AuditPage />, '/admin/audit?tab=journal&x=reason');
    expect(await screen.findByRole('alert')).toHaveTextContent('L’axe « reason » n’existe pas.');
    expect(chartCalls()).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: 'Revenir au graphique par défaut' }));
    await waitFor(() => expect(chartCalls().at(-1)).toMatchObject({ x: 'day' }));
  });
});
