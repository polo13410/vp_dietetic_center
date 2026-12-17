import { Prisma } from '@prisma/client';

import type { AccessUser } from '../../common/access/patient-access.service';
import { ENCRYPTED_FIELDS } from '../../common/crypto/field-encryption.extension';
import { PRACTICE_TIME_ZONE } from '../../common/paris-time';
import type { PrismaService } from '../../prisma/prisma.service';

/** Copy of CHART_TIME_BUCKETS (@vp/types): the API cannot import that package at run time. */
export const TIME_BUCKETS = ['hour', 'day', 'week', 'month'] as const;
export type TimeBucket = (typeof TIME_BUCKETS)[number];

/** What a chart can group its rows by. */
export interface ChartDimension {
  label: string;
  /** SQL expression (text) over the source's alias: written here, never built from the request */
  sql: Prisma.Sql;
  /** Every value in this order (hours, weekdays): all shown, never ranked */
  domain?: { key: string; label: string }[];
  /** How values read (names, devices); the value itself otherwise */
  labels?: (db: PrismaService, keys: string[]) => Promise<Map<string, string>> | Map<string, string>;
  /** The filter parameter a value can be added to (a click on a bar) */
  filter?: string;
}

/** What a chart measures: rows, distinct values of `of`, or the sum, mean, min or max of a numeric `of`. */
export type ChartMetric = { label: string } & ({ fn: 'count' } | { fn: 'distinct' | 'sum' | 'avg' | 'min' | 'max'; of: Prisma.Sql });

/**
 * A dataset charts can be drawn from. A new one (appointments, invoices…): an entry in
 * CHART_SOURCES, with its own row rule (e.g. `p.practitioner_id = ${user.id}`, as
 * PatientAccessService.patientScope says) and its filter.
 */
export interface ChartSource<F extends object = object> {
  label: string;
  /** Prisma model of `from` (it may join others: no encrypted field of any model may be a dimension or a measure) */
  model: string;
  /** FROM clause, with an alias the expressions use */
  from: Prisma.Sql;
  /** The instant of a row: a UTC timestamp without time zone */
  date: Prisma.Sql;
  /** The rows this user may count; throws when they may not use the source at all */
  rows(user: AccessUser): Prisma.Sql;
  filter: { dto: new () => F; sql: (filter: F) => Prisma.Sql };
  dimensions: Record<string, ChartDimension>;
  metrics: Record<string, ChartMetric>;
}

/** Database columns of every encrypted field: a source may join other tables (a measurement's patient). */
function encryptedColumns(): string[] {
  return Object.entries(ENCRYPTED_FIELDS).flatMap(([model, names]) => {
    const fields = Prisma.dmmf.datamodel.models.find((m) => m.name === model)?.fields ?? [];
    return names.map((name) => fields.find((f) => f.name === name)?.dbName ?? name);
  });
}

/**
 * Refuses a source that would group or measure an encrypted column (it holds ciphertext: every
 * value is unique and unreadable), or whose dimension keys clash with the time steps.
 */
export function checkSource(id: string, source: ChartSource): void {
  if (!Prisma.dmmf.datamodel.models.some((m) => m.name === source.model)) throw new Error(`Chart source ${id}: unknown model ${source.model}`);
  const columns = encryptedColumns();
  const exprs = [
    ...Object.entries(source.dimensions).map(([key, d]) => [`dimension ${key}`, d.sql] as const),
    ...Object.entries(source.metrics).flatMap(([key, m]) => ('of' in m ? [[`metric ${key}`, m.of] as const] : [])),
  ];
  for (const [what, sql] of exprs) {
    const column = columns.find((c) => new RegExp(`\\b${c}\\b`, 'i').test(sql.sql));
    if (column) throw new Error(`Chart source ${id}: ${what} uses the encrypted column ${column}`);
  }
  const clash = Object.keys(source.dimensions).find((k) => (TIME_BUCKETS as readonly string[]).includes(k));
  if (clash) throw new Error(`Chart source ${id}: dimension ${clash} is a time step`);
}

/** A chart's query, checked against its source (see parseChart). */
export interface ChartQuery<F extends object = object> {
  source: ChartSource<F>;
  metric: string;
  x: { time: TimeBucket } | { dimension: string };
  breakdown?: string;
  range: { from: string; to: string };
  filter: F;
}

/** X values ranked by the measure: the first ones, the rest in « Autres ». */
export const X_TOP = 20;
/** Breakdown values: as many as there are distinct series colours (8), the rest in « Autres ». */
export const BREAKDOWN_TOP = 8;

const TIME_FORMAT: Record<TimeBucket, string> = { hour: 'YYYY-MM-DD"T"HH24', day: 'YYYY-MM-DD', week: 'YYYY-MM-DD', month: 'YYYY-MM' };

/** The local (Paris) time of an instant column. */
export const parisTime = (date: Prisma.Sql) => Prisma.sql`((${date}) AT TIME ZONE 'UTC') AT TIME ZONE ${PRACTICE_TIME_ZONE}`;

function timeSql(bucket: TimeBucket, date: Prisma.Sql): Prisma.Sql {
  const p = parisTime(date);
  // A week is keyed by its Monday
  return Prisma.sql`to_char(${bucket === 'week' ? Prisma.sql`date_trunc('week', ${p})` : p}, ${TIME_FORMAT[bucket]})`;
}

const AGGREGATE = { count: 'count(*)', distinct: 'count(DISTINCT v)', sum: 'sum(v)', avg: 'avg(v)', min: 'min(v)', max: 'max(v)' } as const;

/** One row per (x, breakdown) cell, per x, per breakdown value and for all: GROUPING tells which. */
export interface AggregateRow {
  x: string | null;
  xOther: boolean;
  b: string | null;
  bOther: boolean;
  value: number | bigint | Prisma.Decimal | null;
  g: number;
}

/**
 * The chart as one query: the period, the source's rows and the filter, then the measure per X
 * value and breakdown value, with the values past the first ones folded in « Autres ». Totals come
 * from SQL (GROUPING SETS), not sums: a count of distinct patients does not add up.
 */
export function aggregateSql<F extends object>(q: ChartQuery<F>, rows: Prisma.Sql, period: { gte: Date; lt: Date }): Prisma.Sql {
  const { source } = q;
  const metric = source.metrics[q.metric];
  const xDim = 'dimension' in q.x ? source.dimensions[q.x.dimension] : undefined;
  const x = 'time' in q.x ? timeSql(q.x.time, source.date) : xDim!.sql;
  const b = q.breakdown ? source.dimensions[q.breakdown].sql : Prisma.sql`NULL::text`;
  const agg = Prisma.raw(AGGREGATE[metric.fn]);
  // LIMIT NULL is no limit: time steps and ordered values (hours, weekdays) are all kept
  const xTop = xDim && !xDim.domain ? X_TOP : null;
  return Prisma.sql`
    WITH base AS (
      SELECT ${x} AS x, ${b} AS b, ${'of' in metric ? metric.of : Prisma.sql`NULL`} AS v
      FROM ${source.from}
      WHERE ${source.date} >= ${period.gte} AND ${source.date} < ${period.lt} AND ${rows} AND ${source.filter.sql(q.filter)}
    ),
    top_x AS (SELECT x, TRUE AS hit FROM base GROUP BY x ORDER BY ${agg} DESC NULLS LAST, x LIMIT ${xTop}),
    top_b AS (SELECT b, TRUE AS hit FROM base GROUP BY b ORDER BY ${agg} DESC NULLS LAST, b LIMIT ${BREAKDOWN_TOP}),
    -- Hash joins on (is null, value), not a lookup per row: Postgres would re-rank all rows for each one
    tagged AS (
      SELECT CASE WHEN tx.hit THEN base.x END AS x, tx.hit IS NULL AS xo, CASE WHEN tb.hit THEN base.b END AS b, tb.hit IS NULL AS bo, base.v
      FROM base
      LEFT JOIN top_x tx ON (tx.x IS NULL) = (base.x IS NULL) AND coalesce(tx.x, '') = coalesce(base.x, '')
      LEFT JOIN top_b tb ON (tb.b IS NULL) = (base.b IS NULL) AND coalesce(tb.b, '') = coalesce(base.b, '')
    )
    SELECT x, xo AS "xOther", b, bo AS "bOther", ${agg} AS value, GROUPING(x, xo, b, bo)::int AS g
    FROM tagged GROUP BY GROUPING SETS ((x, xo, b, bo), (x, xo), (b, bo), ())`;
}

// ─── Shared by the sources ────────────────────────────────────────────────────

/** A source without a filter of its own (the practice's sources). */
export class NoChartFilter {}
export const NO_FILTER = { dto: NoChartFilter, sql: () => Prisma.sql`TRUE` };

/** Labels known in advance (statuses, actions). */
export const fixedLabels = (labels: Record<string, string>) => () => new Map(Object.entries(labels));

/** A user's name (who did it, the practitioner). */
export const userNames: ChartDimension['labels'] = async (db, keys) => {
  const users = await db.user.findMany({ where: { id: { in: keys } }, select: { id: true, firstName: true, lastName: true } });
  return new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`]));
};

/** A patient as a file reference, never a name. */
export const patientRefs: ChartDimension['labels'] = (_, keys) => new Map(keys.map((k) => [k, `#${k.slice(0, 8)}`]));

const WEEKDAYS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

/** The weekday and the hour of a row, in Paris. */
export const weekdayAndHour = (date: Prisma.Sql): Record<'weekday' | 'hourOfDay', ChartDimension> => ({
  weekday: {
    label: 'Jour de la semaine',
    sql: Prisma.sql`extract(isodow FROM ${parisTime(date)})::int::text`,
    domain: WEEKDAYS.map((label, i) => ({ key: String(i + 1), label })),
  },
  hourOfDay: {
    label: 'Heure',
    sql: Prisma.sql`extract(hour FROM ${parisTime(date)})::int::text`,
    domain: Array.from({ length: 24 }, (_, h) => ({ key: String(h), label: `${h} h` })),
  },
});

/** Copies of ChartSourceInfo and ChartData (@vp/types, which documents them). */
export interface ChartSourceInfo {
  label: string;
  metrics: { key: string; label: string }[];
  dimensions: { key: string; label: string; filter?: string }[];
}
export interface ChartData {
  range: { from: string; to: string };
  buckets: { key: string | null; label: string; other?: true; total: number }[];
  series: { key: string | null; label: string; other?: true; total: number; values: number[] }[];
  total: number;
}
