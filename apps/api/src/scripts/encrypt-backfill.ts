/**
 * Run by the migration job after `prisma migrate deploy`: encrypts the clinical texts still in
 * clear (written before the field encryption), then validates the CHECK constraints that refuse
 * them (migration 20261205120000_field_encryption), and the document files stored in clear.
 * Does nothing once everything is encrypted.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { Prisma, PrismaClient } from '@prisma/client';

import { DataKeys, wrapperFromEnv } from '../common/crypto/data-keys';
import { ENCRYPTED_PREFIX } from '../common/crypto/field-crypto';
import { ENCRYPTED_FIELDS, withFieldEncryption } from '../common/crypto/field-encryption.extension';
import { StorageService } from '../modules/documents/storage.service';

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

/** Every document's file, soft-deleted ones included (their file is still stored). */
export async function encryptDocumentFiles(base: PrismaClient, storage: StorageService): Promise<number> {
  let encrypted = 0;
  for (const { gcsPath } of await base.document.findMany({ select: { gcsPath: true } })) {
    if (await storage.encryptStored(gcsPath)) encrypted++;
  }
  return encrypted;
}

if (require.main === module) {
  const base = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL }) });
  // The API's storage settings: the bucket, required in production (NODE_ENV)
  const env: Record<string, string | undefined> = {
    'gcs.bucketName': process.env.GCS_BUCKET_NAME,
    nodeEnv: process.env.NODE_ENV,
    UPLOAD_DIR: process.env.UPLOAD_DIR,
  };
  const storage = new StorageService({ get: (key: string) => env[key] } as never, new DataKeys(base, wrapperFromEnv()));
  Promise.all([encryptBackfill(base), encryptDocumentFiles(base, storage)])
    .then(([values, files]) =>
      console.log(`Field encryption: ${values} value(s) and ${files} file(s) encrypted, constraints validated`),
    )
    .finally(() => base.$disconnect())
    .catch((error) => {
      console.error('Field encryption backfill failed', error instanceof Error ? error.message : error);
      process.exit(1);
    });
}
