import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PatientAccessService } from '../../common/access/patient-access.service';
import { createMockUser, mockPrisma } from '../../test/setup';

import { SearchService } from './search.service';

describe('SearchService', () => {
  let service: SearchService;
  const user = createMockUser();

  beforeEach(() => {
    vi.clearAllMocks();
    service = new SearchService(mockPrisma as any, new PatientAccessService(mockPrisma as any));
  });

  describe('globalSearch', () => {
    it('searches patients, appointments and sessions in parallel', async () => {
      mockPrisma.patient.findMany.mockResolvedValue([{ id: 'p1', firstName: 'Marie' }]);
      mockPrisma.appointment.findMany.mockResolvedValue([]);
      mockPrisma.consultation.findMany.mockResolvedValue([]);

      const result = await service.search('Marie', user as any);

      expect(result.patients).toHaveLength(1);
      expect(result.appointments).toHaveLength(0);
      expect(result.consultations).toHaveLength(0);
    });

    it('searches her session notes once decrypted, without the notes in the response', async () => {
      mockPrisma.patient.findMany.mockResolvedValue([]);
      mockPrisma.appointment.findMany.mockResolvedValue([]);
      const patient = { id: 'p1', firstName: 'Marie', lastName: 'Durand' };
      mockPrisma.consultation.findMany.mockResolvedValue([
        { id: 's1', date: new Date('2026-12-01'), habits: 'Grignote le SOIR', sessionWork: null, advice: null, patient },
        { id: 's2', date: new Date('2026-11-01'), habits: null, sessionWork: 'Bilan', advice: 'Fruits', patient },
      ]);

      const result = await service.search('soir', user as any);

      expect(result.consultations).toEqual([{ id: 's1', date: new Date('2026-12-01'), patient }]);
      // No filter on the encrypted notes: the database cannot read them
      expect(mockPrisma.consultation.findMany.mock.calls[0][0].where).toEqual({ practitionerId: user.id });
    });

    it('returns empty results for empty query', async () => {
      mockPrisma.patient.findMany.mockResolvedValue([]);
      mockPrisma.appointment.findMany.mockResolvedValue([]);
      mockPrisma.consultation.findMany.mockResolvedValue([]);

      const result = await service.search('', user as any);
      expect(result.patients).toHaveLength(0);
    });
  });

});
