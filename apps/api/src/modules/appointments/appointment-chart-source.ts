import { ForbiddenException } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';

import { type ChartSource, fixedLabels, NO_FILTER, patientRefs, userNames, weekdayAndHour } from '../charts/chart-source';

/**
 * Appointments as a chart source, scoped as PatientAccessService.appointmentScope: a practitioner
 * counts hers, an assistant (who schedules for everyone) all of them, an admin none (no patient data).
 */
export const appointmentChartSource: ChartSource = {
  label: 'Rendez-vous',
  model: 'Appointment',
  from: Prisma.sql`appointment ap`,
  date: Prisma.sql`ap.start_at`,
  rows: (user) => {
    if (user.role === UserRole.PRATICIENNE) return Prisma.sql`ap.practitioner_id = ${user.id}`;
    if (user.role === UserRole.ASSISTANTE) return Prisma.sql`TRUE`;
    throw new ForbiddenException('Les rendez-vous ne sont pas accessibles aux administrateurs.');
  },
  filter: NO_FILTER,
  metrics: {
    appointments: { label: 'Rendez-vous', fn: 'count' },
    patients: { label: 'Patients distincts', fn: 'distinct', of: Prisma.sql`ap.patient_id` },
  },
  dimensions: {
    status: {
      label: 'Statut',
      sql: Prisma.sql`ap.status::text`,
      labels: fixedLabels({ SCHEDULED: 'Planifié', CONFIRMED: 'Confirmé', COMPLETED: 'Terminé', CANCELLED: 'Annulé', NO_SHOW: 'Absent' }),
    },
    mode: { label: 'Mode', sql: Prisma.sql`ap.type::text`, labels: fixedLabels({ IN_PERSON: 'Au cabinet', VIDEO: 'Visio', PHONE: 'Téléphone' }) },
    formula: {
      label: 'Type de rendez-vous',
      sql: Prisma.sql`ap.formula_id`,
      labels: async (db, keys) =>
        new Map((await db.formula.findMany({ where: { id: { in: keys } }, select: { id: true, label: true } })).map((f) => [f.id, f.label])),
    },
    practitioner: { label: 'Praticienne', sql: Prisma.sql`ap.practitioner_id`, labels: userNames },
    patient: { label: 'Dossier', sql: Prisma.sql`ap.patient_id`, labels: patientRefs },
    ...weekdayAndHour(Prisma.sql`ap.start_at`),
  },
};
