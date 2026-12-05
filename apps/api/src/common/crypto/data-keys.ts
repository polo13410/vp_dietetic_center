import { randomBytes } from 'crypto';

import type { PrismaClient } from '@prisma/client';
import { GoogleAuth } from 'google-auth-library';

import { decryptToken, encryptToken } from '../../modules/google-calendar/token-crypto';

import { DEK_BYTES, type DataKey } from './field-crypto';

/** Wraps a data key with the key-encryption key, which never leaves Cloud KMS. */
export interface KeyWrapper {
  wrap(key: Buffer): Promise<string>;
  unwrap(wrapped: string): Promise<Buffer>;
}

/** Cloud KMS: the wrapped form names the key version, so KMS rotations need nothing here. */
export function kmsWrapper(keyName: string): KeyWrapper {
  const auth = new GoogleAuth({ scopes: 'https://www.googleapis.com/auth/cloudkms' });
  const call = async (verb: 'encrypt' | 'decrypt', data: object) => {
    const client = await auth.getClient();
    const res = await client.request<{ ciphertext?: string; plaintext?: string }>({
      url: `https://cloudkms.googleapis.com/v1/${keyName}:${verb}`,
      method: 'POST',
      data,
    });
    return res.data;
  };
  return {
    wrap: async (key) => (await call('encrypt', { plaintext: key.toString('base64') })).ciphertext!,
    unwrap: async (wrapped) => Buffer.from((await call('decrypt', { ciphertext: wrapped })).plaintext!, 'base64'),
  };
}

/** Development and tests: a fixed local key instead of Cloud KMS. */
const LOCAL_KEK = Buffer.alloc(32, 'dev-field-kek');
export const localWrapper: KeyWrapper = {
  wrap: async (key) => encryptToken(key.toString('base64'), LOCAL_KEK),
  unwrap: async (wrapped) => Buffer.from(decryptToken(wrapped, LOCAL_KEK), 'base64'),
};

/** KMS_KEY_NAME (projects/…/cryptoKeys/…) is required in production; local key elsewhere. */
export function wrapperFromEnv(env = process.env): KeyWrapper {
  const name = env.KMS_KEY_NAME?.trim();
  if (name) return kmsWrapper(name);
  if (env.NODE_ENV === 'production') throw new Error('KMS_KEY_NAME must be set in production');
  return localWrapper;
}

/**
 * The data keys, unwrapped once per process and kept in memory. New values are encrypted with
 * the newest key; adding a row to data_key is how a data key is rotated.
 */
export class DataKeys {
  private readonly cache = new Map<string, Promise<Buffer>>();
  private current?: Promise<DataKey>;

  constructor(
    private readonly db: Pick<PrismaClient, 'dataKey'>,
    private readonly wrapper: KeyWrapper,
  ) {}

  /** The key new values are encrypted with: created on first use. */
  forWriting(): Promise<DataKey> {
    this.current ??= this.loadCurrent().catch((error) => {
      this.current = undefined;
      throw error;
    });
    return this.current;
  }

  async byId(id: string): Promise<Buffer> {
    let key = this.cache.get(id);
    if (!key) {
      key = this.db.dataKey
        .findUniqueOrThrow({ where: { id } })
        .then((row) => this.wrapper.unwrap(row.wrappedKey));
      key.catch(() => this.cache.delete(id));
      this.cache.set(id, key);
    }
    return key;
  }

  private async loadCurrent(): Promise<DataKey> {
    const row =
      (await this.db.dataKey.findFirst({ orderBy: { createdAt: 'desc' } })) ??
      (await this.db.dataKey.create({ data: { wrappedKey: await this.wrapper.wrap(randomBytes(DEK_BYTES)) } }));
    return { id: row.id, key: await this.byId(row.id) };
  }
}
