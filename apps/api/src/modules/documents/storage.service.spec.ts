import { randomBytes } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

import { NotFoundException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const bucketFile = { save: vi.fn(), exists: vi.fn(), download: vi.fn(), delete: vi.fn() };
const bucket = { file: vi.fn((..._args: unknown[]) => bucketFile), getFiles: vi.fn() };
vi.mock('@google-cloud/storage', () => ({
  Storage: vi.fn(function Storage() {
    return { bucket: vi.fn(() => bucket) };
  }),
}));

import { encryptFile, isEncryptedFile } from '../../common/crypto/field-crypto';

import { StorageService } from './storage.service';

const dek = { id: 'dek-1', key: randomBytes(32) };
const keys = { forWriting: async () => dek, byId: async () => dek.key } as any;

const config = (values: Record<string, string | undefined>) => ({ get: (key: string) => values[key] }) as any;
const file = (name: string) =>
  ({ originalname: name, buffer: Buffer.from('%PDF-1.4 test'), size: 13, mimetype: 'application/pdf' }) as any;

const readAll = async (stream: NodeJS.ReadableStream) => {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString();
};

describe('StorageService', () => {
  beforeEach(() => vi.clearAllMocks());

  describe('without a bucket (development)', () => {
    let dir: string;
    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-docs-'));
    });
    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

    it('stores the file under a random name in the patient folder, and reads it back', async () => {
      const storage = new StorageService(config({ UPLOAD_DIR: dir }), keys);
      const stored = await storage.upload(file('Bilan sanguin Marie.PDF'), 'p1');

      expect(stored.storagePath).toMatch(/^patients\/p1\/[0-9a-f-]{36}\.pdf$/);
      expect(stored.storagePath).not.toContain('Marie');
      expect(await readAll(await storage.read(stored.storagePath))).toBe('%PDF-1.4 test');
    });

    it('refuses paths that leave the storage folder', async () => {
      const storage = new StorageService(config({ UPLOAD_DIR: dir }), keys);
      await expect(storage.read('../../etc/passwd')).rejects.toThrow(NotFoundException);
      await expect(storage.read('patients/p1/missing.pdf')).rejects.toThrow(NotFoundException);
    });

    it('encrypts a file stored in clear once, and leaves a missing one alone', async () => {
      const storage = new StorageService(config({ UPLOAD_DIR: dir }), keys);
      fs.mkdirSync(path.join(dir, 'patients/p1'), { recursive: true });
      fs.writeFileSync(path.join(dir, 'patients/p1/old.pdf'), '%PDF-1.4 test');

      await expect(storage.encryptStored('patients/p1/old.pdf')).resolves.toBe(true);
      expect(isEncryptedFile(fs.readFileSync(path.join(dir, 'patients/p1/old.pdf')))).toBe(true);
      await expect(storage.encryptStored('patients/p1/old.pdf')).resolves.toBe(false);
      expect(await readAll(await storage.read('patients/p1/old.pdf'))).toBe('%PDF-1.4 test');
      await expect(storage.encryptStored('patients/p1/missing.pdf')).resolves.toBe(false);
    });

    it('refuses to start in production, where the disk is lost on restart', () => {
      expect(() => new StorageService(config({ nodeEnv: 'production', UPLOAD_DIR: dir }), keys)).toThrow(
        /GCS_BUCKET_NAME/,
      );
    });
  });

  describe('with a bucket', () => {
    const storage = () => new StorageService(config({ 'gcs.bucketName': 'docs', nodeEnv: 'production' }), keys);

    it('saves the file encrypted in the bucket, the document type kept in the database only', async () => {
      const stored = await storage().upload(file('scan.pdf'), 'p1');
      expect(bucket.file).toHaveBeenCalledWith(stored.storagePath);
      expect(bucketFile.save).toHaveBeenCalledWith(expect.any(Buffer), {
        contentType: 'application/octet-stream',
        resumable: false,
      });
      const saved: Buffer = bucketFile.save.mock.calls[0][0];
      expect(isEncryptedFile(saved)).toBe(true);
      expect(saved.includes('%PDF')).toBe(false);
      expect(stored.sizeBytes).toBe(13);
    });

    it('decrypts an existing file, and reports a missing one', async () => {
      bucketFile.exists.mockResolvedValueOnce([true]);
      bucketFile.download.mockResolvedValueOnce([encryptFile(Buffer.from('%PDF-1.4 test'), dek, 'patients/p1/a.pdf')]);
      expect(await readAll(await storage().read('patients/p1/a.pdf'))).toBe('%PDF-1.4 test');

      bucketFile.exists.mockResolvedValueOnce([false]);
      await expect(storage().read('patients/p1/b.pdf')).rejects.toThrow(NotFoundException);
    });

    it('deletes every version of every file of a patient folder', async () => {
      bucket.getFiles.mockResolvedValueOnce([
        [
          { name: 'patients/p1/a.pdf', metadata: { generation: '1' } },
          { name: 'patients/p1/a.pdf', metadata: { generation: '2' } },
          { name: 'patients/p1/b.pdf', metadata: {} },
        ],
      ]);
      await expect(storage().deletePrefix('patients/p1/')).resolves.toBe(3);
      expect(bucket.getFiles).toHaveBeenCalledWith({ prefix: 'patients/p1/', versions: true });
      expect(bucket.file.mock.calls).toEqual([
        ['patients/p1/a.pdf', { generation: '1' }],
        ['patients/p1/a.pdf', { generation: '2' }],
        ['patients/p1/b.pdf'],
      ]);
      expect(bucketFile.delete).toHaveBeenCalledTimes(3);
      expect(bucketFile.delete).toHaveBeenCalledWith({ ignoreNotFound: true });
    });

    it('deletes every version of the given files only', async () => {
      bucket.getFiles.mockResolvedValueOnce([
        [
          { name: 'old/a.pdf', metadata: { generation: '7' } },
          // Same beginning, another file: kept
          { name: 'old/a.pdf.bak', metadata: { generation: '8' } },
        ],
      ]);
      await expect(storage().deleteFiles(['old/a.pdf'])).resolves.toBe(1);
      expect(bucket.file).toHaveBeenCalledWith('old/a.pdf', { generation: '7' });
      expect(bucket.file).not.toHaveBeenCalledWith('old/a.pdf.bak', expect.anything());
    });

    it('never deletes a whole bucket or a top folder', async () => {
      for (const prefix of ['', 'patients/', 'patients', 'patients/p1', '../p1/', 'patients/p1/x/']) {
        await expect(storage().deletePrefix(prefix)).rejects.toThrow(/deletePrefix/);
      }
      expect(bucket.getFiles).not.toHaveBeenCalled();
    });
  });

  describe('deleting without a bucket (development)', () => {
    let dir: string;
    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vp-docs-'));
    });
    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

    it('removes the patient folder, and only it', async () => {
      const storage = new StorageService(config({ UPLOAD_DIR: dir }), keys);
      const a = await storage.upload(file('a.pdf'), 'p1');
      await storage.upload(file('b.pdf'), 'p1');
      const other = await storage.upload(file('c.pdf'), 'p2');

      await expect(storage.deletePrefix('patients/p1/')).resolves.toBe(2);
      await expect(storage.read(a.storagePath)).rejects.toThrow(NotFoundException);
      expect(await readAll(await storage.read(other.storagePath))).toBe('%PDF-1.4 test');
      // Already gone: nothing to do
      await expect(storage.deletePrefix('patients/p1/')).resolves.toBe(0);
    });

    it('removes single files, a missing one being fine', async () => {
      const storage = new StorageService(config({ UPLOAD_DIR: dir }), keys);
      const a = await storage.upload(file('a.pdf'), 'p1');
      await expect(storage.deleteFiles([a.storagePath, 'patients/p1/missing.pdf'])).resolves.toBe(1);
      await expect(storage.read(a.storagePath)).rejects.toThrow(NotFoundException);
    });
  });
});
