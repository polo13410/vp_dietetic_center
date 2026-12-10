import { IsDateString, Matches, registerDecorator } from 'class-validator';

import { AuditFilterDto } from './audit-filter';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DAYS = 366;

/** A check on the whole period, reported on the field it decorates. */
const PeriodCheck = (name: string, check: (days: number) => boolean, message: string) => (object: object, propertyName: string) =>
  registerDecorator({
    name,
    target: object.constructor,
    propertyName,
    options: { message },
    validator: {
      validate: (_: unknown, args) => {
        const { from, to } = args!.object as StatsQueryDto;
        const days = (Date.parse(to) - Date.parse(from)) / DAY_MS + 1;
        // An invalid day is reported by the format checks
        return Number.isNaN(days) || check(days);
      },
    },
  });

/** The stats period (inclusive Paris days, 366 at most) and the shared filter. */
export class StatsQueryDto extends AuditFilterDto {
  @Matches(DAY, { message: 'Indiquez le début de la période au format AAAA-MM-JJ.' })
  @IsDateString({ strict: true }, { message: 'Le début de la période n’est pas une date valide.' })
  from!: string;

  @Matches(DAY, { message: 'Indiquez la fin de la période au format AAAA-MM-JJ.' })
  @IsDateString({ strict: true }, { message: 'La fin de la période n’est pas une date valide.' })
  @PeriodCheck('periodOrder', (days) => days >= 1, 'La fin de la période précède son début.')
  @PeriodCheck('periodLength', (days) => days <= MAX_DAYS, `La période ne peut pas dépasser ${MAX_DAYS} jours.`)
  to!: string;
}
