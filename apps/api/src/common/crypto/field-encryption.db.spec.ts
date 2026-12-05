/*
 * Field encryption on a real database: a scratch database at the migration before it, filled with
 * clinical texts in clear, then migrated and backfilled as the migration job does. Then writes and
 * reads through the encrypting client, nested writes included.
 * Runs when TEST_DATABASE_URL is set (CI does; its user may create databases); skipped otherwise.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { encryptBackfill } from '../../scripts/encrypt-backfill';

import { withFieldEncryption } from './field-encryption.extension';

const url = process.env.TEST_DATABASE_URL;
const MIGRATION = '20261205120000_field_encryption';
const prismaDir = resolve(__dirname, '../../../prisma');

function databaseUrl(base: string, name: string) {
  const parsed = new URL(base);
  parsed.pathname = `/${name}`;
  return parsed.toString();
}

describe.skipIf(!url)('field encryption on a real database', () => {
  const name = `vp_fle_${Date.now()}`;
  const scratchUrl = url ? databaseUrl(url, name) : '';
  let admin: PrismaClient;
  let raw: PrismaClient;
  let db: PrismaClient;
  let dir: string;

  const deploy = () =>
    execFileSync(
      process.execPath,
      [require.resolve('prisma/build/index.js'), 'migrate', 'deploy', '--schema', join(dir, 'schema.prisma')],
      { env: { ...process.env, DATABASE_URL: scratchUrl }, stdio: 'pipe' },
    );
  const copyMigration = (migration: string) =>
    cpSync(join(prismaDir, 'migrations', migration), join(dir, 'migrations', migration), { recursive: true });
  const stored = async (table: string, column: string, id: string) =>
    (await raw.$queryRawUnsafe<{ v: string }[]>(`SELECT "${column}" AS v FROM "${table}" WHERE id = $1`, id))[0].v;

  beforeAll(async () => {
    admin = new PrismaClient({ datasourceUrl: url });
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    dir = mkdtempSync(join(tmpdir(), 'vp-fle-'));
    cpSync(join(prismaDir, 'schema.prisma'), join(dir, 'schema.prisma'));
    cpSync(join(prismaDir, 'migrations', 'migration_lock.toml'), join(dir, 'migrations', 'migration_lock.toml'));
    for (const migration of readdirSync(join(prismaDir, 'migrations')).sort()) {
      if (migration < MIGRATION && !migration.endsWith('.toml')) copyMigration(migration);
    }
    deploy();

    raw = new PrismaClient({ datasourceUrl: scratchUrl });
    const run = (sql: string) => raw.$executeRawUnsafe(sql);
    await run(`INSERT INTO "user" (id, email, first_name, last_name, role, updated_at)
      VALUES ('u-1', 'praticienne@test.local', 'Valérie', 'Dupont', 'PRATICIENNE', now())`);
    await run(`INSERT INTO patient (id, practitioner_id, first_name, last_name, consultation_reason, family_situation, updated_at)
      VALUES ('p-1', 'u-1', 'Martine', 'Roux', 'Perte de poids', 'Mariée', now())`);
    await run(`INSERT INTO consultation (id, patient_id, practitioner_id, date, habits, advice, updated_at)
      VALUES ('c-old', 'p-1', 'u-1', '2026-11-24 09:00', 'Grignote le soir', 'Fruits', now())`);

    copyMigration(MIGRATION);
    deploy();
    db = withFieldEncryption(new PrismaClient({ datasourceUrl: scratchUrl })) as unknown as PrismaClient;
  }, 120_000);

  afterAll(async () => {
    await db?.$disconnect();
    await raw?.$disconnect();
    if (admin) {
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      await admin.$disconnect();
    }
    if (dir) rmSync(dir, { recursive: true, force: true });
  });

  it('refuses a clinical text in clear as soon as the migration ran', async () => {
    await expect(
      raw.$executeRawUnsafe(`INSERT INTO file_entry (id, patient_id, field, content, date, updated_at)
        VALUES ('f-clear', 'p-1', 'HEALTH', 'Diabète', '2026-11-24', now())`),
    ).rejects.toThrow(/file_entry_content_encrypted/);
  });

  // Several texts on a row: one update for the row, the constraints checking the whole new row
  it('encrypts the texts written before, then validates the constraints; a second run does nothing', async () => {
    expect(await encryptBackfill(raw)).toBe(4);
    expect(await stored('consultation', 'habits', 'c-old')).toMatch(/^enc1\./);
    expect(await stored('patient', 'consultation_reason', 'p-1')).toMatch(/^enc1\./);
    const unvalidated = await raw.$queryRawUnsafe<unknown[]>(
      `SELECT conname FROM pg_constraint WHERE conname LIKE '%\\_encrypted' AND NOT convalidated`,
    );
    expect(unvalidated).toEqual([]);
    expect(await encryptBackfill(raw)).toBe(0);

    const patient = await db.patient.findUniqueOrThrow({ where: { id: 'p-1' }, include: { consultations: true } });
    expect(patient.consultationReason).toBe('Perte de poids');
    expect(patient.familySituation).toBe('Mariée');
    expect(patient.consultations[0].advice).toBe('Fruits');
    expect(patient.consultations[0].habits).toBe('Grignote le soir');
  });

  it('encrypts nested writes and decrypts nested reads, without touching the caller’s data', async () => {
    const data = {
      id: 'c-new',
      date: new Date('2026-12-01T09:00:00Z'),
      advice: 'Fruits au goûter',
      patient: { connect: { id: 'p-1' } },
      practitioner: { connect: { id: 'u-1' } },
      fileEntries: {
        create: [{ patientId: 'p-1', field: 'ALLERGIES' as const, content: 'Arachide', date: new Date('2026-12-01') }],
      },
    };
    const session = await db.consultation.create({ data, include: { fileEntries: true } });

    expect(data.advice).toBe('Fruits au goûter');
    expect(session.advice).toBe('Fruits au goûter');
    expect(session.fileEntries[0].content).toBe('Arachide');
    expect(await stored('consultation', 'advice', 'c-new')).toMatch(/^enc1\./);
    expect(await stored('file_entry', 'content', session.fileEntries[0].id)).toMatch(/^enc1\./);
  });

  it('refuses a filter or a sort on an encrypted column, even through a relation', async () => {
    await expect(db.consultation.findMany({ where: { advice: { contains: 'Fruits' } } })).rejects.toThrow(
      'Consultation.advice is encrypted',
    );
    await expect(
      db.patient.findMany({ where: { consultations: { some: { habits: { contains: 'soir' } } } } }),
    ).rejects.toThrow('Consultation.habits is encrypted');
    await expect(db.fileEntry.findMany({ orderBy: { content: 'asc' } })).rejects.toThrow('a sort');
  });
});
