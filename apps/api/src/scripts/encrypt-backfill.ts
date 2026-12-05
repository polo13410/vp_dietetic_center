/**
 * Run by the migration job after `prisma migrate deploy`: encrypts the clinical texts still in
 * clear (written before the field encryption), then validates the CHECK constraints that refuse
 * them (migration 20261205120000_field_encryption). Does nothing once everything is encrypted.
 */
import { Prisma, PrismaClient } from '@prisma/client';

import { ENCRYPTED_PREFIX } from '../common/crypto/field-crypto';
import { ENCRYPTED_FIELDS, withFieldEncryption } from '../common/crypto/field-encryption.extension';

const modelOf = (name: string) => Prisma.dmmf.datamodel.models.find((m) => m.name === name)!;
const columnOf = (model: string, field: string) => {
  const f = modelOf(model).fields.find((x) => x.name === field)!;
  return f.dbName ?? f.name;
};

export async function encryptBackfill(base: PrismaClient): Promise<number> {
  const db = withFieldEncryption(base);
  let encrypted = 0;
  for (const [model, fields] of Object.entries(ENCRYPTED_FIELDS)) {
    const table = modelOf(model).dbName ?? model;
    const columns = fields.map((field) => columnOf(model, field));
    const inClear = (column: string) => `"${column}" NOT LIKE '${ENCRYPTED_PREFIX}%'`;
    // Raw SQL: the encrypting client refuses a filter on an encrypted column
    const rows = await base.$queryRawUnsafe<Record<string, string | null>[]>(
      `SELECT "id", ${fields.map((f, i) => `"${columns[i]}" AS "${f}"`).join(', ')} FROM "${table}"
       WHERE ${columns.map(inClear).join(' OR ')}`,
    );
    const delegate = (db as unknown as Record<string, { update(args: object): Promise<unknown> }>)[
      model[0].toLowerCase() + model.slice(1)
    ];
    // All the row's texts in one update: the constraints check the whole new row
    for (const row of rows) {
      const data = Object.fromEntries(
        fields.filter((f) => row[f] !== null && !row[f]!.startsWith(ENCRYPTED_PREFIX)).map((f) => [f, row[f]]),
      );
      await delegate.update({ where: { id: row.id }, data });
      encrypted += Object.keys(data).length;
    }
    for (const column of columns) {
      await base.$executeRawUnsafe(`ALTER TABLE "${table}" VALIDATE CONSTRAINT "${table}_${column}_encrypted"`);
    }
  }
  return encrypted;
}

if (require.main === module) {
  const base = new PrismaClient();
  encryptBackfill(base)
    .then((count) => console.log(`Field encryption: ${count} value(s) encrypted, constraints validated`))
    .finally(() => base.$disconnect())
    .catch((error) => {
      console.error('Field encryption backfill failed', error instanceof Error ? error.message : error);
      process.exit(1);
    });
}
