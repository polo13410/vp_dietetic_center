import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';

import { AppointmentQueryDto, AppointmentSearchDto } from './appointment-query.dto';

function parse<T extends object>(cls: new () => T, body: object) {
  const value = plainToInstance(cls, body, { enableImplicitConversion: true });
  const errors = validateSync(value, { whitelist: true, forbidNonWhitelisted: true });
  return { value, invalid: errors.map((e) => e.property) };
}

describe('AppointmentSearchDto', () => {
  it('accepts a listed column, a direction and the column filters', () => {
    const { invalid } = parse(AppointmentSearchDto, {
      sort: 'duration',
      dir: 'desc',
      statuses: ['SCHEDULED', 'NO_SHOW'],
      types: ['PHONE'],
      patient: 'Dupont',
      durationMax: '60',
    });
    expect(invalid).toEqual([]);
  });

  it('refuses any other sort key, direction or status', () => {
    expect(parse(AppointmentSearchDto, { sort: 'cancelReason' }).invalid).toEqual(['sort']);
    expect(parse(AppointmentSearchDto, { sort: 'patient.lastName' }).invalid).toEqual(['sort']);
    expect(parse(AppointmentSearchDto, { dir: 'random' }).invalid).toEqual(['dir']);
    expect(parse(AppointmentSearchDto, { statuses: ['LOST'] }).invalid).toEqual(['statuses']);
  });

  it('reads a status given once in a URL as a list', () => {
    const { value, invalid } = parse(AppointmentQueryDto, { statuses: 'CONFIRMED' });
    expect(invalid).toEqual([]);
    expect(value.statuses).toEqual(['CONFIRMED']);
  });

  it('never takes a patient name in a URL (GET)', () => {
    expect(parse(AppointmentQueryDto, { patient: 'Dupont' }).invalid).toEqual(['patient']);
  });
});
