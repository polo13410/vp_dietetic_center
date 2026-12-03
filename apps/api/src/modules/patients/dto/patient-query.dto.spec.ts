import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';

import { ageBounds, patientOrder } from '../patients.service';

describe('patientOrder', () => {
  it('sorts empty phones and archive dates last, then by name and id', () => {
    const byName = [{ lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }];
    expect(patientOrder('phone', 'desc')).toEqual([{ phone: { sort: 'desc', nulls: 'last' } }, ...byName]);
    expect(patientOrder('archivedAt', 'asc')).toEqual([{ archivedAt: { sort: 'asc', nulls: 'last' } }, ...byName]);
    expect(patientOrder('name', 'desc')).toEqual([{ lastName: 'desc' }, { firstName: 'desc' }, { id: 'asc' }]);
    expect(patientOrder('bmi', 'desc')).toEqual(byName);
  });
});

import { PatientListQueryDto, PatientQueryDto } from './patient-query.dto';

function invalid<T extends object>(cls: new () => T, body: object) {
  const errors = validateSync(plainToInstance(cls, body, { enableImplicitConversion: true }), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return errors.map((e) => e.property);
}

describe('PatientQueryDto', () => {
  it('accepts a listed column and a direction', () => {
    expect(invalid(PatientQueryDto, { sort: 'lastAppointmentAt', dir: 'desc', ageMin: '18', bmiMax: '25.5' })).toEqual([]);
  });

  it('refuses any other sort key or direction (never a raw field name)', () => {
    expect(invalid(PatientQueryDto, { sort: 'deletedAt' })).toEqual(['sort']);
    expect(invalid(PatientQueryDto, { sort: 'consultationReason' })).toEqual(['sort']);
    expect(invalid(PatientQueryDto, { sort: { lastName: 'asc' } })).toEqual(['sort']);
    expect(invalid(PatientQueryDto, { dir: 'sideways' })).toEqual(['dir']);
    expect(invalid(PatientQueryDto, { where: { id: 'x' } })).toEqual(['where']);
  });

  it('bounds the filters', () => {
    expect(invalid(PatientQueryDto, { name: 'x'.repeat(101) })).toEqual(['name']);
    expect(invalid(PatientQueryDto, { ageMin: -1 })).toEqual(['ageMin']);
    expect(invalid(PatientQueryDto, { archivedFrom: 'hier' })).toEqual(['archivedFrom']);
  });

  it('keeps the name and phone filters out of a URL (GET)', () => {
    expect(invalid(PatientListQueryDto, { name: 'Dupont' })).toEqual(['name']);
    expect(invalid(PatientListQueryDto, { phone: '06' })).toEqual(['phone']);
    expect(invalid(PatientListQueryDto, { search: 'Dupont' })).toEqual(['search']);
    expect(invalid(PatientListQueryDto, { sort: 'age', ageMax: '40' })).toEqual([]);
  });
});

describe('ageBounds', () => {
  it('turns ages into birth dates, both included', () => {
    const today = new Date('2026-12-03T10:00:00Z');
    expect(ageBounds(18, 30, today)).toEqual({
      lte: new Date('2008-12-03T00:00:00Z'),
      gt: new Date('1995-12-03T00:00:00Z'),
    });
    expect(ageBounds(undefined, undefined, today)).toBeNull();
  });
});
