import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ChartData, ChartSourceInfo, ChartTile } from '@vp/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useAuthStore } from '../../stores/authStore';
import { renderWithProviders } from '../../test/patient-fixtures';

import { PracticeCharts } from './PracticeCharts';

const api = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn() }));
vi.mock('../../lib/api', () => ({ default: api, api }));

const SOURCES = [
  { key: 'appointments', label: 'Rendez-vous' },
  { key: 'measurements', label: 'Mesures' },
  { key: 'invoices', label: 'Factures' },
];
const INFO: Record<string, ChartSourceInfo> = {
  appointments: {
    label: 'Rendez-vous',
    metrics: [{ key: 'appointments', label: 'Rendez-vous' }],
    dimensions: [{ key: 'status', label: 'Statut' }],
  },
  measurements: {
    label: 'Mesures',
    metrics: [
      { key: 'measurements', label: 'Mesures' },
      { key: 'average', label: 'Valeur moyenne' },
    ],
    dimensions: [{ key: 'type', label: 'Mesure' }],
  },
};
const BY_STATUS: ChartData = {
  range: { from: '2026-12-01', to: '2026-12-10' },
  buckets: [
    { key: 'COMPLETED', label: 'Terminé', total: 12 },
    { key: 'NO_SHOW', label: 'Absent', total: 2 },
  ],
  series: [],
  total: 14,
};

function serve(sources: typeof SOURCES, tiles: { id: string; chart: ChartTile }[] = []) {
  // Her account: what the last save sent
  let blocks: unknown = tiles.map((t) => ({ ...t, size: 'M', hidden: false }));
  const me = () => ({ data: { id: 'u-1', role: 'PRATICIENNE', ui: { layouts: { charts: { blocks } } } } });
  api.get.mockImplementation(async (url: string) => {
    if (url === '/charts/sources') return { data: sources };
    if (url.startsWith('/charts/sources/')) return { data: INFO[url.slice('/charts/sources/'.length)] };
    if (url === '/charts/aggregate') return { data: BY_STATUS };
    if (url === '/me') return me();
    throw new Error(`unexpected GET ${url}`);
  });
  api.patch.mockImplementation(async (_: string, body: { blocks: unknown }) => {
    blocks = body.blocks;
    return me();
  });
}

const chartCalls = () => api.get.mock.calls.filter(([url]) => url === '/charts/aggregate').map(([, c]) => c.params);

describe('PracticeCharts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
    useAuthStore.setState({
      user: { id: 'u-1', email: 'v@example.com', firstName: 'Valérie', lastName: 'Dupont', role: 'PRATICIENNE' as never },
      isAuthenticated: true,
    });
  });
  afterEach(() => vi.useRealTimers());

  it('shows nothing to a user without any source', async () => {
    serve([]);
    const { container } = renderWithProviders(<PracticeCharts />);
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/charts/sources'));
    expect(container).toBeEmptyDOMElement();
  });

  it('builds a chart over her own sources only, and pins it on her dashboard', async () => {
    serve(SOURCES);
    const user = userEvent.setup();
    renderWithProviders(<PracticeCharts />);
    await user.click(await screen.findByRole('button', { name: /Ajouter un graphique/ }));
    const dialog = await screen.findByRole('dialog');
    const data = within(dialog).getByRole('group', { name: 'Données' });
    expect(within(data).getAllByRole('button').map((b) => b.textContent)).toEqual(['Rendez-vous', 'Mesures', 'Factures']);
    expect(within(dialog).queryByText('Journal d’accès')).not.toBeInTheDocument();
    await waitFor(() => expect(chartCalls().at(-1)).toEqual({ source: 'appointments', metric: 'appointments', x: 'day', range: '30d' }));

    // Another source: its own first measure
    await user.click(within(data).getByRole('button', { name: 'Mesures' }));
    await waitFor(() => expect(chartCalls().at(-1)).toEqual({ source: 'measurements', metric: 'measurements', x: 'day', range: '30d' }));
    await user.click(within(dialog).getByRole('button', { name: 'Enregistrer' }));

    await waitFor(() => expect(api.patch).toHaveBeenCalled(), { timeout: 2000 });
    expect(api.patch).toHaveBeenCalledWith('/me/preferences/layout', {
      tab: 'charts',
      blocks: [
        {
          id: expect.stringMatching(/^chart:[a-z0-9]+$/),
          size: 'M',
          hidden: false,
          chart: { title: 'Mesures par jour', source: 'measurements', metric: 'measurements', x: 'day', range: '30d' },
        },
      ],
    });
    expect(await screen.findByRole('heading', { name: 'Mesures par jour' })).toBeInTheDocument();
  });

  it('shows her pinned charts, each on its own period', async () => {
    serve(SOURCES, [{ id: 'chart:a1', chart: { title: 'Rendez-vous par statut', source: 'appointments', metric: 'appointments', x: 'status', range: 'month' } }]);
    renderWithProviders(<PracticeCharts />);
    const card = (await screen.findByRole('heading', { name: 'Rendez-vous par statut' })).closest('section')!;
    expect(await within(card).findByText('Absent')).toBeInTheDocument();
    expect(card).toHaveTextContent('Mois en cours · 14 rendez-vous');
    expect(chartCalls()).toContainEqual({ source: 'appointments', metric: 'appointments', x: 'status', range: 'month' });
  });
});
