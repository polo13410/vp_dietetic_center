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

const entry = {
  id: 'e1',
  action: 'READ',
  entity: 'patient',
  entityId: null,
  patientId: '1a2b3c4d-0000-4000-8000-000000000000',
  ipAddress: '10.0.0.1',
  deviceId: 'd1',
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
          : url === '/audit-logs/devices'
            ? { data: [{ id: 'd1', label: 'Chrome · Windows', user: 'Valérie Pera' }] }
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
    await waitFor(() => expect(lastParams()).toMatchObject({ deviceIds: ['d1'] }));
  });

  it('exports the filtered journal as CSV, without paging', async () => {
    renderWithProviders(<AuditPage />, '/admin/audit?tab=journal');
    await screen.findByText('Valérie Pera');
    vi.mocked(api.get).mockResolvedValueOnce({ data: new Blob(['x']) });
    fireEvent.click(screen.getByRole('button', { name: /Exporter \(CSV\)/ }));
    await waitFor(() => expect(download.saveFile).toHaveBeenCalled());
    const [, config] = vi.mocked(api.get).mock.calls.find(([url]) => url === '/audit-logs/export')!;
    expect(config).toMatchObject({ params: { sort: 'createdAt', dir: 'desc' }, responseType: 'blob' });
    expect(config!.params).not.toHaveProperty('page');
    expect(config!.params).not.toHaveProperty('limit');
  });

  it('shows the API message when the export is refused', async () => {
    renderWithProviders(<AuditPage />, '/admin/audit?tab=journal');
    await screen.findByText('Valérie Pera');
    vi.mocked(api.get).mockRejectedValueOnce({ response: { data: { message: 'Trop de lignes.' } } });
    fireEvent.click(screen.getByRole('button', { name: /Exporter \(CSV\)/ }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Trop de lignes.' })));
  });

  it('opens on the surveillance tab by default', async () => {
    renderWithProviders(<AuditPage />, '/admin/audit');
    expect(await screen.findByText('Surveillance', { selector: 'p' })).toBeInTheDocument();
  });
});
