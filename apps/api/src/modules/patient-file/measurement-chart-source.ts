import { ForbiddenException } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';

import { type ChartMetric, type ChartSource, fixedLabels, NO_FILTER, patientRefs } from '../charts/chart-source';

const TYPES = {
  WEIGHT: ['weight', 'Poids (kg)'],
  HEIGHT: ['height', 'Taille (cm)'],
  WAIST: ['waist', 'Tour de taille (cm)'],
  HIP: ['hip', 'Tour de hanches (cm)'],
  BODY_FAT: ['bodyFat', 'Masse grasse (%)'],
  MUSCLE_MASS: ['muscleMass', 'Masse musculaire (kg)'],
} as const;
const STATS = [
  ['avg', 'Avg', 'moyenne'],
  ['min', 'Min', 'minimum'],
  ['max', 'Max', 'maximum'],
] as const;

/** The mean, lowest and highest value of each type: one unit per measure (kg and cm never mixed). */
const valueMetrics: Record<string, ChartMetric> = Object.fromEntries(
  Object.entries(TYPES).flatMap(([type, [key, label]]) =>
    STATS.map(([fn, suffix, name]) => [
      `${key}${suffix}`,
      { label: `${label} — ${name}`, fn, of: Prisma.sql`CASE WHEN m.type::text = ${type} THEN m.value END` },
    ]),
  ),
);

/**
 * Measurements as a chart source: the patient's file, so `full` access as
 * PatientAccessService.patientScope gives it: a practitioner's own patients only.
 */
export const measurementChartSource: ChartSource = {
  label: 'Mesures',
  model: 'Measurement',
  from: Prisma.sql`measurement m JOIN patient p ON p.id = m.patient_id`,
  // A day (no time): its Paris midnight
  date: Prisma.sql`m.measured_at::timestamp`,
  rows: (user) => {
    if (user.role !== UserRole.PRATICIENNE) throw new ForbiddenException('Les mesures sont réservées à la praticienne qui suit le patient.');
    return Prisma.sql`p.practitioner_id = ${user.id}`;
  },
  filter: NO_FILTER,
  metrics: {
    measurements: { label: 'Mesures', fn: 'count' },
    patients: { label: 'Patients distincts', fn: 'distinct', of: Prisma.sql`m.patient_id` },
    ...valueMetrics,
  },
  dimensions: {
    type: {
      label: 'Mesure',
      sql: Prisma.sql`m.type::text`,
      labels: fixedLabels(Object.fromEntries(Object.entries(TYPES).map(([type, [, label]]) => [type, label]))),
    },
    patient: { label: 'Dossier', sql: Prisma.sql`m.patient_id`, labels: patientRefs },
  },
};
