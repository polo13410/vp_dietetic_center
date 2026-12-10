import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { toast } from '../../components/ui/toaster';
import api from '../../lib/api';
import * as download from '../../lib/download';
import { renderWithProviders } from '../../test/patient-fixtures';

import AuditPage from './AuditPage';

vi.mock('../../lib/api', () => ({ default: { get: vi.fn(), patch: vi.fn() } }));
vi.mock('../../components/ui/toaster', () => ({ toast: vi.fn() }));
vi.mock('../../lib/download', () => ({ saveFile: vi.fn() }));

const DEVICE = '5f1e2d3c-4b5a-4968-8776-a5b4c3d2e1f0';

const entry = {
  id: 'e1',
  action: 'READ',
  entity: 'patient',
  entityId: null,
  patientId: '1a2b3c4d-0000-4000-8000-000000000000',
  ipAddress: '10.0.0.1',
  deviceId: DEVICE,
  deviceLabel: 'Chrome · Windows',
  createdAt: '2026-12-01T10:00:00.000Z',
  user: { id: 'u1', firstName: 'Valérie', lastName: 'Pera', role: 'PRATICIENNE' },
};

const auditCalls = () => vi.mocked(api.get).mock.calls.filter(([url]) => url === '/audit-logs');
const lastParams = () => (auditCalls().at(-1)![1] as { params: Record<string, unknown> }).params;

describe('AuditPage', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockReset();
    vi.mocked(api.get).mockImplementation(async (url: string) =>
      url === '/users'
        ? { data: [{ id: 'u1', firstName: 'Valérie', lastName: 'Pera' }] }
        : url === '/audit-logs/ip-addresses'
          ? { data: ['10.0.0.1', '192.168.1.10'] }
          : url === '/audit-logs/stats' || url.startsWith('/charts/')
            ? Promise.reject(new Error('not served here'))
          : url === '/audit-logs/signals'
            ? { data: [] }
          : url === '/audit-logs/devices'
            ? { data: [{ id: DEVICE, label: 'Chrome · Windows', user: 'Valérie Pera' }] }
          : { data: { data: [entry], meta: { total: 1, totalPages: 1 } } },
    );
  });

  it('lists the newest entries first, then sorts by a column', async () => {
    renderWithProviders(<AuditPage />, '/admin/audit?tab=journal');
    await screen.findByText('Valérie Pera');
    expect(lastParams()).toMatchObject({ sort: 'createdAt', dir: 'desc', page: '1', limit: '50' });
    expect(screen.getByRole('columnheader', { name: /Date/ })).toHaveAttribute('aria-sort', 'descending');

    fireEvent.click(screen.getByRole('button', { name: 'Utilisateur' }));
    await waitFor(() => expect(lastParams()).toMatchObject({ sort: 'user', dir: 'asc' }));
  });

  it('filters by action and by a file reference, then resets', async () => {
    renderWithProviders(<AuditPage />, '/admin/audit?tab=journal');
    await screen.findByText('Valérie Pera');

    fireEvent.click(screen.getByRole('button', { name: 'Filtrer la colonne Action' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Téléchargement' }));
    await waitFor(() => expect(lastParams()).toMatchObject({ actions: ['EXPORT'] }));

    fireEvent.click(screen.getByRole('button', { name: 'Voir tous les accès au dossier #1a2b3c4d' }));
    await waitFor(() => expect(lastParams()).toMatchObject({ patientRef: entry.patientId }));

    fireEvent.click(screen.getByRole('button', { name: 'Filtrer la colonne Adresse IP' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: '192.168.1.10' }));
    await waitFor(() => expect(lastParams()).toMatchObject({ ips: ['192.168.1.10'] }));

    fireEvent.click(screen.getByRole('button', { name: 'Réinitialiser les filtres' }));
    await waitFor(() => expect(lastParams()).not.toHaveProperty('actions'));
    expect(lastParams()).not.toHaveProperty('patientRef');
    expect(lastParams()).not.toHaveProperty('ips');
  });

  it('shows the device and filters by it', async () => {
    renderWithProviders(<AuditPage />, '/admin/audit?tab=journal');
    await screen.findByText('Chrome · Windows');

    fireEvent.click(screen.getByRole('button', { name: 'Filtrer la colonne Appareil' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Chrome · Windows — Valérie Pera' }));
    await waitFor(() => expect(lastParams()).toMatchObject({ deviceIds: [DEVICE] }));
  });

  it('exports the filtered journal as CSV, without paging', async () => {
    renderWithProviders(<AuditPage />, '/admin/audit?tab=journal');
    await screen.findByText('Valérie Pera');
    fireEvent.click(screen.getByRole('button', { name: 'Filtrer la colonne Action' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Téléchargement' }));
    await waitFor(() => expect(lastParams()).toMatchObject({ actions: ['EXPORT'] }));
    vi.mocked(api.get).mockResolvedValueOnce({ data: new Blob(['x']) });
    fireEvent.click(screen.getByRole('button', { name: /Exporter \(CSV\)/ }));
    await waitFor(() => expect(download.saveFile).toHaveBeenCalled());
    const [, config] = vi.mocked(api.get).mock.calls.find(([url]) => url === '/audit-logs/export')!;
    expect(config).toMatchObject({ params: { actions: ['EXPORT'], sort: 'createdAt', dir: 'desc' }, responseType: 'blob' });
    expect(config!.params).not.toHaveProperty('page');
    expect(config!.params).not.toHaveProperty('limit');
  });

  it('cannot export when a list filter’s text matches no value (the table is empty, the export would drop that filter)', async () => {
    renderWithProviders(<AuditPage />, '/admin/audit?tab=journal');
    await screen.findByText('Valérie Pera');
    fireEvent.click(screen.getByRole('button', { name: 'Filtrer la colonne Sur' }));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzz' } });
    const button = screen.getByRole('button', { name: /Exporter \(CSV\)/ });
    await waitFor(() => expect(button).toBeDisabled());
    fireEvent.click(button);
    expect(vi.mocked(api.get).mock.calls.some(([url]) => url === '/audit-logs/export')).toBe(false);
  });

  // With responseType 'blob', axios hands the error body over as a Blob
  const refuse = async (body: string) => {
    renderWithProviders(<AuditPage />, '/admin/audit?tab=journal');
    await screen.findByText('Valérie Pera');
    const data = new Blob([body], { type: 'application/json' });
    vi.mocked(api.get).mockRejectedValueOnce({ response: { status: 400, data } });
    fireEvent.click(screen.getByRole('button', { name: /Exporter \(CSV\)/ }));
  };

  it('shows the API message of a refused export, read from the blob body', async () => {
    const message = 'L’export est limité à 10 000 lignes. Réduisez la période ou ajoutez un filtre.';
    await refuse(JSON.stringify({ message }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: message })));
  });

  it('falls back to a generic message when the blob body is not JSON', async () => {
    await refuse('Bad gateway');
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'L’export n’a pas pu être préparé. Réessayez.' })),
    );
  });

  it('opens on the filters of the URL and keeps the journal’s own there, for the other tab', async () => {
    renderWithProviders(<AuditPage />, '/admin/audit?tab=journal&actions=EXPORT&ips=10.0.0.0/8&ips=1.2&from=2026-11-01&to=2026-11-30');
    await screen.findByText('Valérie Pera');
    expect(lastParams()).toMatchObject({ actions: ['EXPORT'], ips: ['10.0.0.0/8'], from: new Date('2026-11-01T00:00:00').toISOString() });

    // The network from the URL is ticked; once unticked, a network is typed
    fireEvent.click(screen.getByRole('button', { name: 'Filtrer la colonne Adresse IP (filtre actif)' }));
    fireEvent.click(screen.getByRole('checkbox', { name: '10.0.0.0/8' }));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '2a01:cb15::/32' } });
    await waitFor(() => expect(lastParams()).toMatchObject({ actions: ['EXPORT'], ips: ['2a01:cb15::/32'] }));
  });

  it('opens on the surveillance tab by default', async () => {
    renderWithProviders(<AuditPage />, '/admin/audit');
    expect(await screen.findByText(/rien à vérifier/i)).toBeInTheDocument();
  });
});
