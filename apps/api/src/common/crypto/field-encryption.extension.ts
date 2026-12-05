import { Prisma, type PrismaClient } from '@prisma/client';

import { DataKeys, wrapperFromEnv } from './data-keys';
import { type DataKey, dataKeyIdOf, decryptField, encryptField, isEncrypted } from './field-crypto';

/**
 * The clinical free texts, encrypted in the database (see field-crypto.ts). Identity, contact and
 * invoices stay in clear: they are searched, sorted and kept 10 years.
 * Each column also has a CHECK constraint refusing a value in clear (migration
 * 20261205120000_field_encryption): add a column here and there together.
 */
export const ENCRYPTED_FIELDS: Readonly<Record<string, readonly string[]>> = {
  Patient: ['consultationReason', 'familySituation'],
  Appointment: ['reason'],
  Consultation: ['habits', 'sessionWork', 'advice'],
  Measurement: ['note'],
  FileEntry: ['content'],
  LifeEvent: ['title'],
  GpReport: ['content'],
  Task: ['description'],
  Document: ['description'],
  Consent: ['evidence'],
};

/** Relation fields of each model → the related model, from Prisma's schema. */
const RELATIONS = new Map(
  Prisma.dmmf.datamodel.models.map((model) => [
    model.name,
    new Map(model.fields.filter((f) => f.kind === 'object').map((f) => [f.name, f.type])),
  ]),
);

const isEncryptedField = (model: string, field: string) => ENCRYPTED_FIELDS[model]?.includes(field) ?? false;
const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !(value instanceof Date) && !Buffer.isBuffer(value);

/** A filter or a sort on an encrypted column would silently match nothing: refuse it. */
function assertNotQueried(model: string, clause: unknown, what: string): void {
  if (Array.isArray(clause)) return clause.forEach((c) => assertNotQueried(model, c, what));
  if (!isObject(clause)) return;
  for (const [key, value] of Object.entries(clause)) {
    if (isEncryptedField(model, key)) throw new Error(`${model}.${key} is encrypted: it cannot be used in ${what}`);
    const related = RELATIONS.get(model)?.get(key);
    if (key === 'AND' || key === 'OR' || key === 'NOT') assertNotQueried(model, value, what);
    else if (related) {
      // The related filter itself, or wrapped in some/every/none/is/isNot
      assertNotQueried(related, value, what);
      if (isObject(value)) for (const v of Object.values(value)) assertNotQueried(related, v, what);
    }
  }
}

function encryptValue(value: unknown, dek: DataKey, column: string): unknown {
  if (typeof value === 'string') return encryptField(value, dek, column);
  if (isObject(value) && typeof value.set === 'string') return { ...value, set: encryptField(value.set, dek, column) };
  return value;
}

/**
 * A copy of a write's data with its clinical texts encrypted, nested writes included. Copied, not
 * changed in place: a caller reusing its data object must not see it encrypted twice.
 */
function encryptData(model: string, data: unknown, dek: DataKey): unknown {
  if (Array.isArray(data)) return data.map((row) => encryptData(model, row, dek));
  if (!isObject(data)) return data;
  const out: Record<string, unknown> = { ...data };
  for (const [key, value] of Object.entries(data)) {
    const related = RELATIONS.get(model)?.get(key);
    if (isEncryptedField(model, key)) out[key] = encryptValue(value, dek, `${model}.${key}`);
    else if (related && isObject(value)) out[key] = encryptNested(related, value, dek);
  }
  return out;
}

/** Nested writes on a relation: create, createMany, connectOrCreate, upsert, update, updateMany. */
function encryptNested(model: string, ops: Record<string, unknown>, dek: DataKey): Record<string, unknown> {
  const enc = (data: unknown) => encryptData(model, data, dek);
  const map = (value: unknown, fn: (item: Record<string, unknown>) => unknown) =>
    Array.isArray(value) ? value.map((item) => (isObject(item) ? fn(item) : item)) : isObject(value) ? fn(value) : value;
  const out = { ...ops };
  if ('create' in ops) out.create = enc(ops.create);
  if ('createMany' in ops) out.createMany = map(ops.createMany, (m) => ({ ...m, data: enc(m.data) }));
  if ('connectOrCreate' in ops) out.connectOrCreate = map(ops.connectOrCreate, (c) => ({ ...c, create: enc(c.create) }));
  if ('upsert' in ops) out.upsert = map(ops.upsert, (u) => ({ ...u, create: enc(u.create), update: enc(u.update) }));
  for (const op of ['update', 'updateMany'] as const) {
    if (op in ops) out[op] = map(ops[op], (u) => ('data' in u && 'where' in u ? { ...u, data: enc(u.data) } : enc(u)));
  }
  return out;
}

/** Decrypts the clinical texts of a result in place (a fresh object from Prisma), relations included. */
async function decryptResult(model: string, result: unknown, keys: DataKeys): Promise<void> {
  if (Array.isArray(result)) {
    for (const item of result) await decryptResult(model, item, keys);
    return;
  }
  if (!isObject(result)) return;
  for (const [key, value] of Object.entries(result)) {
    if (typeof value === 'string' && isEncrypted(value) && isEncryptedField(model, key)) {
      result[key] = decryptField(value, await keys.byId(dataKeyIdOf(value)), `${model}.${key}`);
    } else {
      const related = RELATIONS.get(model)?.get(key);
      if (related) await decryptResult(related, value, keys);
    }
  }
}

/** Encrypts on the way in, decrypts on the way out, for every model and operation. */
export function fieldEncryption(keys: DataKeys) {
  return Prisma.defineExtension({
    name: 'field-encryption',
    query: {
      $allModels: {
        async $allOperations({ model, args, query }) {
          const a = { ...(args as Record<string, unknown>) };
          assertNotQueried(model, a.where, 'a filter');
          assertNotQueried(model, a.orderBy, 'a sort');
          for (const part of ['data', 'create', 'update'] as const) {
            if (a[part] !== undefined) a[part] = encryptData(model, a[part], await keys.forWriting());
          }
          const result = await query(a as typeof args);
          await decryptResult(model, result, keys);
          return result;
        },
      },
    },
  });
}

/** The client with the field encryption, its data keys wrapped by KMS_KEY_NAME (local key in development). */
export function withFieldEncryption<T extends PrismaClient>(client: T) {
  return client.$extends(fieldEncryption(new DataKeys(client, wrapperFromEnv())));
}
