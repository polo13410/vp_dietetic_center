import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { IsIn, IsOptional, Matches, validateSync } from 'class-validator';

import type { AccessUser } from '../../common/access/patient-access.service';
import type { ChartTile } from '../../common/layout/patient-layout';
import { appointmentChartSource } from '../appointments/appointment-chart-source';
import { auditChartSource } from '../audit/audit-chart-source';
import { invoiceChartSource } from '../invoices/invoice-chart-source';
import { measurementChartSource } from '../patient-file/measurement-chart-source';

import { resolveRange, timeBuckets } from './chart-range';
import { type ChartQuery, type ChartSource, checkSource, TIME_BUCKETS, type TimeBucket } from './chart-source';

/** The datasets charts can be drawn from. */
export const CHART_SOURCES: Record<string, ChartSource> = { audit: auditChartSource as ChartSource };
// shortcut: built but not offered yet (charts are the admin's for now); move them into CHART_SOURCES to open charts to dietitians
export const PRACTICE_CHART_SOURCES: Record<string, ChartSource> = {
  appointments: appointmentChartSource,
  measurements: measurementChartSource,
  invoices: invoiceChartSource,
};
// At startup: a source that would group an encrypted column never runs
for (const [id, source] of Object.entries({ ...CHART_SOURCES, ...PRACTICE_CHART_SOURCES })) checkSource(id, source);

const KEY = /^[a-zA-Z]{1,40}$/;
const MAX_DAYS = 366;
/** More bars than that cannot be read (nor drawn): 400 days, or 16 days of hours */
export const MAX_BUCKETS = 400;

/** The chart's own parameters; every other one belongs to the source's filter. */
class ChartParamsDto {
  @IsIn(Object.keys(CHART_SOURCES), { message: 'Source de données inconnue.' }) source!: string;
  @Matches(KEY, { message: 'Mesure inconnue.' }) metric!: string;
  @Matches(KEY, { message: 'Axe X inconnu.' }) x!: string;
  @IsOptional() @Matches(KEY, { message: 'Répartition inconnue.' }) breakdown?: string;
  @Matches(/^[a-z0-9.-]{2,30}$/, { message: 'Période inconnue.' }) range!: string;
}
const CHART_PARAMS = ['source', 'metric', 'x', 'breakdown', 'range'];

/** Like the global ValidationPipe: unknown parameters are refused, lists converted. */
function validated<T extends object>(cls: new () => T, plain: object): T {
  const value = plainToInstance(cls, plain, { enableImplicitConversion: true });
  // forbidUnknownValues: a source without a filter (no rules) still refuses any parameter
  const errors = validateSync(value, { whitelist: true, forbidNonWhitelisted: true, forbidUnknownValues: false });
  if (errors.length) throw new BadRequestException(errors.flatMap((e) => Object.values(e.constraints ?? {})));
  return value;
}

const fail = (message: string): never => {
  throw new BadRequestException(message);
};

/**
 * A chart's query string, checked against the registry: its source, a measure, an X axis (a time
 * step or a dimension), an optional breakdown, a period (preset or « from..to ») and the source's
 * filter. `today`: the Paris day presets are read from.
 */
export function parseChart(query: Record<string, unknown>, today: string): ChartQuery & { sourceId: string } {
  const own = Object.fromEntries(Object.entries(query).filter(([k]) => CHART_PARAMS.includes(k)));
  const rest = Object.fromEntries(Object.entries(query).filter(([k]) => !CHART_PARAMS.includes(k)));
  const params = validated(ChartParamsDto, own);
  const source = CHART_SOURCES[params.source];
  const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);

  if (!has(source.metrics, params.metric)) fail('Mesure inconnue.');
  const time = (TIME_BUCKETS as readonly string[]).includes(params.x) ? (params.x as TimeBucket) : undefined;
  if (!time && !has(source.dimensions, params.x)) fail('Axe X inconnu.');
  if (params.breakdown !== undefined && !has(source.dimensions, params.breakdown)) fail('Répartition inconnue.');
  if (params.breakdown === params.x) fail('La répartition doit être différente de l’axe X.');
  // Stacked columns add up their parts: a mean, a minimum or a maximum does not
  if (params.breakdown !== undefined && ['avg', 'min', 'max'].includes(source.metrics[params.metric].fn))
    fail('Une moyenne, un minimum ou un maximum ne s’additionne pas : choisissez « Aucune » répartition.');

  const range = resolveRange(params.range, today) ?? fail('Période inconnue.');
  if (range.to < range.from) fail('La fin de la période précède son début.');
  if (timeBuckets('day', range.from, range.to).length > MAX_DAYS) fail(`La période ne peut pas dépasser ${MAX_DAYS} jours.`);
  if (time && timeBuckets(time, range.from, range.to).length > MAX_BUCKETS)
    fail('Trop de barres pour cette période : choisissez un pas plus large ou une période plus courte.');

  return {
    sourceId: params.source,
    source,
    metric: params.metric,
    x: time ? { time } : { dimension: params.x },
    ...(params.breakdown && { breakdown: params.breakdown }),
    range,
    filter: validated(source.filter.dto, rest),
  };
}

/** Throws when this user could not draw this pinned chart: unknown measure or axis, bad period, source not hers. */
export function checkTile(tile: ChartTile, user: AccessUser, today: string): void {
  const { source, metric, x, breakdown, range } = tile;
  parseChart({ source, metric, x, ...(breakdown && { breakdown }), range }, today).source.rows(user);
}
