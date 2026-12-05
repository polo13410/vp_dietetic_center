import { Injectable } from '@nestjs/common';
import { User } from '@prisma/client';

import { PatientAccessService } from '../../common/access/patient-access.service';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class SearchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: PatientAccessService,
  ) {}

  async search(query: string, user: User) {
    if (!query || query.trim().length < 2) return { patients: [], appointments: [], consultations: [] };

    const q = query.trim();
    const apptScope = this.access.appointmentScope(user);

    const [patients, appointments, consultations] = await Promise.all([
      this.prisma.patient.findMany({
        where: {
          ...this.access.patientScope(user, 'record'),
          deletedAt: null,
          OR: [
            { firstName: { contains: q, mode: 'insensitive' } },
            { lastName: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } },
          ],
        },
        select: { id: true, firstName: true, lastName: true, email: true, archivedAt: true },
        take: 5,
      }),
      this.prisma.appointment.findMany({
        where: {
          ...apptScope,
          OR: [
            { formula: { label: { contains: q, mode: 'insensitive' } } },
            { patient: { firstName: { contains: q, mode: 'insensitive' } } },
            { patient: { lastName: { contains: q, mode: 'insensitive' } } },
          ],
        },
        include: {
          patient: { select: { firstName: true, lastName: true } },
          formula: { select: { id: true, label: true } },
        },
        take: 5,
        orderBy: { startAt: 'desc' },
      }),
      this.searchSessions(q, user),
    ]);

    return { patients, appointments, consultations };
  }

  /**
   * Her session notes are encrypted in the database (src/common/crypto): they are decrypted and
   * searched here, newest first.
   * shortcut: reads all her sessions' notes on each search; fine for one practice's thousands of
   * sessions, move to a search index kept encrypted if it gets slow.
   */
  private async searchSessions(q: string, user: User) {
    const needle = q.toLocaleLowerCase('fr');
    const sessions = await this.prisma.consultation.findMany({
      where: { practitionerId: user.id },
      select: {
        id: true,
        date: true,
        habits: true,
        sessionWork: true,
        advice: true,
        patient: { select: { id: true, firstName: true, lastName: true } },
      },
      orderBy: { date: 'desc' },
    });
    return sessions
      .filter((s) => [s.habits, s.sessionWork, s.advice].some((text) => text?.toLocaleLowerCase('fr').includes(needle)))
      .slice(0, 5)
      .map(({ id, date, patient }) => ({ id, date, patient }));
  }
}
