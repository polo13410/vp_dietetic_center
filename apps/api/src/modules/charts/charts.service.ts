import { ForbiddenException, Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import type { AccessUser } from '../../common/access/patient-access.service';
import { parisDay, parisDays } from '../../common/paris-time';
import { PrismaService } from '../../prisma/prisma.service';

import { CHART_SOURCES, parseChart } from './chart-query';
import { timeBuckets } from './chart-range';
import { type AggregateRow, aggregateSql, type ChartData, type ChartDimension, type ChartQuery, type ChartSourceInfo } from './chart-source';

const NONE = 'Non renseigné';
const OTHERS = 'Autres';
// GROUPING(x, xo, b, bo): 0 a cell, 3 an X total, 12 a breakdown total, 15 the grand total
const CELL = 0;
const X_TOTAL = 3;
const B_TOTAL = 12;
/** PostgreSQL's query_canceled: here, the statement timeout */
const QUERY_CANCELED = '57014';

const id = (key: string | null, other: boolean) => (other ? 'other' : key === null ? 'none' : `=${key}`);
const num = (v: AggregateRow['value']) => (v === null ? 0 : Number(v));

@Injectable()
export class ChartsService {
  constructor(private readonly prisma: PrismaService) {}

  /** The sources this user may draw from (the others are not even named). */
  sources(user: AccessUser): { key: string; label: string }[] {
    return Object.entries(CHART_SOURCES).flatMap(([key, source]) => {
      try {
        source.rows(user);
        return [{ key, label: source.label }];
      } catch (error) {
        if (error instanceof ForbiddenException) return [];
        throw error;
      }
    });
  }

  /** The measures and dimensions of a source, for the chart editor's menus. */
  describe(sourceId: string, user: AccessUser): ChartSourceInfo {
    const source = Object.prototype.hasOwnProperty.call(CHART_SOURCES, sourceId) ? CHART_SOURCES[sourceId] : undefined;
    if (!source) throw new NotFoundException('Source de données inconnue.');
    source.rows(user);
    return {
      label: source.label,
      metrics: Object.entries(source.metrics).map(([key, m]) => ({ key, label: m.label })),
      dimensions: Object.entries(source.dimensions).map(([key, d]) => ({ key, label: d.label, ...(d.filter && { filter: d.filter }) })),
    };
  }

  /** A chart, ready to draw: see ChartData. */
  async aggregate(query: Record<string, unknown>, user: AccessUser, today = parisDay(new Date())): Promise<ChartData> {
    const q = parseChart(query, today);
    const rows = q.source.rows(user);
    const sql = aggregateSql(q, rows, parisDays(q.range.from, q.range.to));
    // Postgres itself cancels a slow chart: a request aborted upstream would keep its pool connection busy
    const [, result] = await this.prisma
      .$transaction(
        [this.prisma.$executeRaw`SET LOCAL statement_timeout = '10s'`, this.prisma.$queryRaw<AggregateRow[]>(sql)],
        // Prisma 7 gives batch transactions a 5 s timeout: keep it past the statement timeout, or its P2028 hides the 57014
        { timeout: 15_000 },
      )
      .catch((error: unknown) => {
        // Prisma 7 (pg driver adapter): the Postgres code is on the adapter's error, not on meta.code
        const cause = (error as { meta?: { driverAdapterError?: { cause?: { originalCode?: string } } } }).meta
          ?.driverAdapterError?.cause;
        if (error instanceof Prisma.PrismaClientKnownRequestError && cause?.originalCode === QUERY_CANCELED) {
          throw new ServiceUnavailableException('Ce graphique prend trop de temps à calculer. Réduisez la période.');
        }
        throw error;
      });
    return this.fold(q, result);
  }

  private async fold(q: ChartQuery, rows: AggregateRow[]): Promise<ChartData> {
    const xDim = 'dimension' in q.x ? q.source.dimensions[q.x.dimension] : undefined;
    const bDim = q.breakdown ? q.source.dimensions[q.breakdown] : undefined;
    const of = (g: number) => rows.filter((r) => r.g === g);

    // The X values: every time step, every value of an ordered dimension, else ranked by the measure
    const xTotals = new Map(of(X_TOTAL).map((r) => [id(r.x, r.xOther), r]));
    const xKeys: { key: string | null; other: boolean }[] =
      'time' in q.x
        ? timeBuckets(q.x.time, q.range.from, q.range.to).map((key) => ({ key, other: false }))
        : xDim!.domain
          ? xDim!.domain.map(({ key }) => ({ key, other: false }))
          : ranked(of(X_TOTAL), 'x');
    const xLabels = xDim ? await this.labels(xDim, xKeys) : new Map<string | null, string>();

    const cells = new Map(of(CELL).map((r) => [`${id(r.x, r.xOther)}|${id(r.b, r.bOther)}`, num(r.value)]));
    const bKeys = bDim ? ranked(of(B_TOTAL), 'b') : [];
    const bLabels = bDim ? await this.labels(bDim, bKeys) : new Map<string | null, string>();
    const bTotals = new Map(of(B_TOTAL).map((r) => [id(r.b, r.bOther), num(r.value)]));

    return {
      range: q.range,
      buckets: xKeys.map(({ key, other }) => ({
        key: other ? null : key,
        label: other ? OTHERS : (xLabels.get(key) ?? key ?? NONE),
        ...(other && { other: true as const }),
        total: num(xTotals.get(id(key, other))?.value ?? null),
      })),
      series: bKeys.map(({ key, other }) => ({
        key: other ? null : key,
        label: other ? OTHERS : (bLabels.get(key) ?? key ?? NONE),
        ...(other && { other: true as const }),
        total: bTotals.get(id(key, other)) ?? 0,
        values: xKeys.map((x) => cells.get(`${id(x.key, x.other)}|${id(key, other)}`) ?? 0),
      })),
      total: num(of(15)[0]?.value ?? null),
    };
  }

  /** Labels of these values: the dimension's domain or lookup, the value itself otherwise. */
  private async labels(dim: ChartDimension, keys: { key: string | null }[]): Promise<Map<string | null, string>> {
    const values = keys.flatMap((k) => (k.key === null ? [] : [k.key]));
    if (dim.domain) return new Map(dim.domain.map((d) => [d.key, d.label]));
    return new Map(dim.labels && values.length ? await dim.labels(this.prisma, values) : []);
  }
}

/** Values by the measure, highest first (then by value), « Autres » last. */
function ranked(rows: AggregateRow[], axis: 'x' | 'b') {
  const other = axis === 'x' ? 'xOther' : 'bOther';
  return rows
    .map((r) => ({ key: r[axis], other: r[other], value: num(r.value) }))
    .sort((a, b) => Number(a.other) - Number(b.other) || b.value - a.value || String(a.key).localeCompare(String(b.key)))
    .map(({ key, other: o }) => ({ key, other: o }));
}
