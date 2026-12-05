/*
 * The migration that puts measurements and medical file versions written in a session back on
 * the session's day (read in Paris, as the API does): those left behind when the session was
 * moved, and measurements of a session just after midnight that took the UTC day before. Life
 * events, entries without a session and invoices are untouched.
 * Builds a scratch database at the previous migration, fills it, then applies the new one.
 * Runs when TEST_DATABASE_URL is set (CI does; its user may create databases); skipped otherwise.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const url = process.env.TEST_DATABASE_URL;
const MIGRATION = '20261203110000_align_session_dates';
const prismaDir = resolve(__dirname, '../../prisma');

/** The same server, another database. */
function databaseUrl(base: string, name: string) {
  const parsed = new URL(base);
  parsed.pathname = `/${name}`;
  return parsed.toString();
}

/** "2026-11-24" of a date-only column. */
const day = (date: Date) => date.toISOString().slice(0, 10);

describe.skipIf(!url)('session dates migration on existing data', () => {
  const name = `vp_migration_${Date.now()}`;
  const scratchUrl = url ? databaseUrl(url, name) : '';
  let admin: PrismaClient;
  let db: PrismaClient;
  let dir: string;

  /** `prisma migrate deploy` with the migrations copied into `dir`. */
  const deploy = () =>
    execFileSync(
      process.execPath,
      [require.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema', join(dir, 'schema.prisma')],
      { env: { ...process.env, DATABASE_URL: scratchUrl }, stdio: 'pipe' },
    );
  const copyMigration = (migration: string) =>
    cpSync(join(prismaDir, 'migrations', migration), join(dir, 'migrations', migration), { recursive: true });

  beforeAll(async () => {
    admin = new PrismaClient({ datasourceUrl: url });
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);

    dir = mkdtempSync(join(tmpdir(), 'vp-migration-'));
    cpSync(join(prismaDir, 'schema.prisma'), join(dir, 'schema.prisma'));
    cpSync(join(prismaDir, 'migrations', 'migration_lock.toml'), join(dir, 'migrations', 'migration_lock.toml'));
    for (const migration of readdirSync(join(prismaDir, 'migrations')).sort()) {
      if (migration < MIGRATION && !migration.endsWith('.toml')) copyMigration(migration);
    }
    deploy();

    db = new PrismaClient({ datasourceUrl: scratchUrl });
    const run = (sql: string) => db.$executeRawUnsafe(sql);
    await run(`INSERT INTO "user" (id, email, first_name, last_name, role, updated_at)
      VALUES ('u-val', 'praticienne@test.local', 'Valérie', 'Dupont', 'PRATICIENNE', now())`);
    await run(`INSERT INTO patient (id, practitioner_id, first_name, last_name, updated_at)
      VALUES ('p-1', 'u-val', 'Martine', 'Roux', now())`);
    // Moved from the 20th to the 24th; the other one on 3 December at 00:30 in Paris (UTC: the 2nd)
    await run(`INSERT INTO consultation (id, patient_id, practitioner_id, date, updated_at) VALUES
      ('c-moved', 'p-1', 'u-val', '2026-11-24 09:00', now()),
      ('c-night', 'p-1', 'u-val', '2026-12-02 23:30', now()),
      ('c-right', 'p-1', 'u-val', '2026-11-10 09:00', now())`);
    await run(`INSERT INTO measurement (id, patient_id, consultation_id, type, value, measured_at) VALUES
      ('m-moved', 'p-1', 'c-moved', 'WEIGHT', 78.2, '2026-11-20'),
      ('m-night', 'p-1', 'c-night', 'WEIGHT', 77.9, '2026-12-02'),
      ('m-right', 'p-1', 'c-right', 'WEIGHT', 79.0, '2026-11-10'),
      ('m-alone', 'p-1', NULL, 'HEIGHT', 159, '2026-09-01')`);
    await run(`INSERT INTO file_entry (id, patient_id, consultation_id, field, content, date, updated_at) VALUES
      ('f-moved', 'p-1', 'c-moved', 'HEALTH', 'Hypertension', '2026-11-20', '2026-11-20 10:00'),
      ('f-right', 'p-1', 'c-right', 'TASTES', 'Fruits', '2026-11-10', '2026-11-10 10:00'),
      ('f-alone', 'p-1', NULL, 'ALLERGIES', 'Aucune', '2026-10-01', '2026-10-01 10:00')`);
    await run(`INSERT INTO life_event (id, patient_id, consultation_id, date, title, updated_at)
      VALUES ('e-moved', 'p-1', 'c-moved', '2026-11-15', 'Déménagement', now())`);

    copyMigration(MIGRATION);
    deploy();
  }, 120_000);

  afterAll(async () => {
    await db?.$disconnect();
    if (admin) {
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      await admin.$disconnect();
    }
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  const measuredOn = async (id: string) => day((await db.measurement.findUniqueOrThrow({ where: { id } })).measuredAt);

  it('puts what was left behind by a moved session on its new day', async () => {
    expect(await measuredOn('m-moved')).toBe('2026-11-24');
    const entry = await db.fileEntry.findUniqueOrThrow({ where: { id: 'f-moved' } });
    expect(day(entry.date)).toBe('2026-11-24');
    expect(entry.content).toBe('Hypertension');
  });

  it('reads the session day in Paris, not in UTC', async () => {
    expect(await measuredOn('m-night')).toBe('2026-12-03');
  });

  it('leaves the rest as it was', async () => {
    expect(await measuredOn('m-right')).toBe('2026-11-10');
    expect(await measuredOn('m-alone')).toBe('2026-09-01');
    const right = await db.fileEntry.findUniqueOrThrow({ where: { id: 'f-right' } });
    expect(right.updatedAt).toEqual(new Date('2026-11-10T10:00:00Z'));
    expect(day((await db.fileEntry.findUniqueOrThrow({ where: { id: 'f-alone' } })).date)).toBe('2026-10-01');
    // A life event keeps its own date
    expect(day((await db.lifeEvent.findUniqueOrThrow({ where: { id: 'e-moved' } })).date)).toBe('2026-11-15');
  });
});
