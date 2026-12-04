import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';

import { CreateTaskDto } from './create-task.dto';
import { UpdateTaskDto } from './update-task.dto';

const check = (dto: new () => object, body: object) =>
  validateSync(plainToInstance(dto, body), { whitelist: true, forbidNonWhitelisted: true }).map((e) => e.property);

describe('task DTOs', () => {
  // A task assigned to someone else would show them the patient's name (admin, other practitioner)
  it('refuse an assignee', () => {
    expect(check(CreateTaskDto, { title: 'Rappeler', assignedToId: '5f0c6c3e-8c1e-4d7a-9a51-2f1b3c4d5e6f' })).toEqual([
      'assignedToId',
    ]);
    expect(check(UpdateTaskDto, { assignedToId: '5f0c6c3e-8c1e-4d7a-9a51-2f1b3c4d5e6f' })).toEqual(['assignedToId']);
  });

  it('accept a task without one', () => {
    expect(check(CreateTaskDto, { title: 'Rappeler' })).toEqual([]);
  });
});
