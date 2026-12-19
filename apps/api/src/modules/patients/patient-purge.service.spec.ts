import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PatientAccessService } from '../../common/access/patient-access.service';
import { gaxiosError } from '../../test/gaxios-error';
import { createMockUser, mockPrisma } from '../../test/setup';

import { normalizeName, PatientPurgeService } from './patient-purge.service';

const ID = '0b6c7d8e-1f2a-4b3c-9d4e-5f6a7b8c9d0e';
const archived = {
  id: ID,
  practitionerId: 'user-1',
  firstName: 'Marie-Hélène',
  lastName: 'Dupont',
  archivedAt: new Date('2026-11-01'),
};

describe('normalizeName', () => {
  it('ignores case, accents and spaces', () => {
    expect(normalizeName('  marie-helene   DUPONT ')).toBe(normalizeName('Marie-Hélène Dupont'));
    expect(normalizeName('Marie Dupond')).not.toBe(normalizeName('Marie Dupont'));
  });
});

describe('PatientPurgeService', () => {
  let service: PatientPurgeService;
  const user = createMockUser();
  const storage = { deletePrefix: vi.fn(), deleteFiles: vi.fn() };
  const calendar = { deleteEventSilently: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    storage.deletePrefix.mockResolvedValue(2);
    storage.deleteFiles.mockResolvedValue(1);
    calendar.deleteEventSilently.mockResolvedValue(true);
    service = new PatientPurgeService(
      mockPrisma as any,
      new PatientAccessService(mockPrisma as any),
      storage as any,
      calendar as any,
    );
    service.retryDelayMs = 0;
    mockPrisma.patient.findUnique.mockResolvedValue(archived);
    mockPrisma.appointment.findMany.mockResolvedValue([
      { practitionerId: 'user-1', googleEventId: 'evt1', googleEventOwnerId: null, googleCalendarId: null },
      { practitionerId: 'user-1', googleEventId: 'evt2', googleEventOwnerId: 'user-2', googleCalendarId: 'cal' },
      { practitionerId: 'user-1', googleEventId: null, googleEventOwnerId: null, googleCalendarId: null },
    ]);
    mockPrisma.document.findMany.mockResolvedValue([{ gcsPath: `patients/${ID}/a.pdf` }]);
  });

  const purge = (name = 'marie-helene dupont', who: any = user) => service.purge(ID, name, who);

  it('deletes her data in one transaction, then her files and calendar events', async () => {
    await expect(purge()).resolves.toEqual({ id: ID, cleanupPending: false });

    expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1);
    expect(mockPrisma.task.deleteMany).toHaveBeenCalledWith({
      where: { OR: [{ patientId: ID }, { appointment: { patientId: ID } }] },
    });
    expect(mockPrisma.consultation.deleteMany).toHaveBeenCalledWith({ where: { patientId: ID } });
    expect(mockPrisma.document.deleteMany).toHaveBeenCalledWith({ where: { patientId: ID } });
    expect(mockPrisma.appointment.deleteMany).toHaveBeenCalledWith({ where: { patientId: ID } });
    expect(mockPrisma.patient.delete).toHaveBeenCalledWith({ where: { id: ID, archivedAt: { not: null } } });

    expect(storage.deletePrefix).toHaveBeenCalledWith(`patients/${ID}/`);
    // Every file was in her folder: nothing else to delete
    expect(storage.deleteFiles).not.toHaveBeenCalled();
    expect(calendar.deleteEventSilently.mock.calls.map(([e]) => e)).toEqual([
      { ownerId: 'user-1', calendarId: null, eventId: 'evt1' },
      { ownerId: 'user-2', calendarId: 'cal', eventId: 'evt2' },
    ]);
  });

  it('also deletes her files stored outside her folder', async () => {
    mockPrisma.document.findMany.mockResolvedValue([{ gcsPath: `patients/${ID}/a.pdf` }, { gcsPath: 'old/b.pdf' }]);
    await purge();
    expect(storage.deleteFiles).toHaveBeenCalledWith(['old/b.pdf']);
  });

  it('tries a failed clean-up again, and answers anyway with what is left to do', async () => {
    const warn = vi.spyOn((service as any).logger, 'warn').mockImplementation(() => undefined);
    storage.deletePrefix.mockRejectedValue(Object.assign(new Error(`patients/${ID}/a.pdf`), { code: 503 }));
    calendar.deleteEventSilently
      .mockRejectedValueOnce(Object.assign(new Error('token'), { response: { status: 500 } }))
      .mockResolvedValueOnce(true)
      // The second practitioner's calendar cannot be reached: not tried again
      .mockResolvedValueOnce(false);

    await expect(purge()).resolves.toEqual({ id: ID, cleanupPending: true });

    expect(storage.deletePrefix).toHaveBeenCalledTimes(3);
    expect(calendar.deleteEventSilently).toHaveBeenCalledTimes(3);
    const logged = warn.mock.calls.map(([m]) => String(m)).join('\n');
    expect(logged).toContain('2 clean-up step(s) left to do');
    expect(logged).toContain('(503)');
    // Ids and status codes only
    expect(logged).not.toMatch(/Dupont|Marie|a\.pdf|token/);
  });

  it('logs the status of a real gaxios error', async () => {
    const warn = vi.spyOn((service as any).logger, 'warn').mockImplementation(() => undefined);
    storage.deletePrefix.mockRejectedValue(await gaxiosError(503));
    await purge();
    expect(warn.mock.calls.map(([m]) => String(m)).join('\n')).toContain('(503)');
  });

  it('waits a little longer before each new try', async () => {
    vi.useFakeTimers();
    try {
      service.retryDelayMs = 100;
      storage.deletePrefix.mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(1);
      mockPrisma.appointment.findMany.mockResolvedValue([]);
      const pending = purge();
      await vi.advanceTimersByTimeAsync(100);
      await expect(pending).resolves.toEqual({ id: ID, cleanupPending: false });
      expect(storage.deletePrefix).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('refuses a patient who is not archived', async () => {
    mockPrisma.patient.findUnique.mockResolvedValue({ ...archived, archivedAt: null });
    await expect(purge()).rejects.toThrow(BadRequestException);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('refuses a name that does not match', async () => {
    await expect(purge('Marie Dupont')).rejects.toThrow('Le nom saisi ne correspond pas');
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('refuses another practitioner’s patient', async () => {
    await expect(purge(undefined, createMockUser({ id: 'user-2' }))).rejects.toThrow(ForbiddenException);
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('refuses an assistant, who never has full access', async () => {
    await expect(purge(undefined, createMockUser({ id: 'a1', role: UserRole.ASSISTANTE }))).rejects.toThrow(
      ForbiddenException,
    );
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
  });

  it('reports an unknown or already deleted patient', async () => {
    mockPrisma.patient.findUnique.mockResolvedValue(null);
    await expect(purge()).rejects.toThrow(NotFoundException);
    expect(mockPrisma.patient.findUnique.mock.calls[0][0].where).toEqual({ id: ID });
  });
});
