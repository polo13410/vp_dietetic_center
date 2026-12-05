import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { Readable } from 'stream';

import { Storage } from '@google-cloud/storage';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { DataKeys } from '../../common/crypto/data-keys';
import { dataKeyIdOfFile, decryptFile, encryptFile, isEncryptedFile } from '../../common/crypto/field-crypto';

export interface StoredFile {
  storagePath: string;
  sizeBytes: number;
  mimeType: string;
}

/**
 * Where document files live: the environment's Cloud Storage bucket when GCS_BUCKET_NAME is
 * set (deployed environments; access through the API's service account), else a local folder
 * (development). Containers lose their disk on restart, so deployed environments must use the
 * bucket.
 *
 * Files are encrypted by the API before they are stored (src/common/crypto), with the same data
 * keys as the clinical texts: the bucket alone shows nothing of a document.
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly bucket;
  private readonly localDir: string;

  constructor(
    config: ConfigService,
    private readonly keys: DataKeys,
  ) {
    const bucketName = config.get<string>('gcs.bucketName');
    this.bucket = bucketName ? new Storage().bucket(bucketName) : null;
    this.localDir = config.get<string>('UPLOAD_DIR') || path.join(process.cwd(), '.uploads');
    if (!this.bucket) {
      if (config.get<string>('nodeEnv') === 'production') {
        throw new Error('GCS_BUCKET_NAME is required in production: local files would be lost on restart');
      }
      fs.mkdirSync(this.localDir, { recursive: true });
      this.logger.warn(`No GCS_BUCKET_NAME: documents are stored in ${this.localDir}`);
    }
  }

  async upload(file: Express.Multer.File, patientId: string): Promise<StoredFile> {
    // Random name: nothing about the patient or the file is guessable from the path
    const storagePath = `patients/${patientId}/${randomUUID()}${path.extname(file.originalname).toLowerCase()}`;
    await this.write(storagePath, encryptFile(file.buffer, await this.keys.forWriting(), storagePath));
    return { storagePath, sizeBytes: file.size, mimeType: file.mimetype };
  }

  /** The file's content, decrypted, to stream to the client. */
  async read(storagePath: string): Promise<Readable> {
    const stored = await this.readStored(storagePath);
    return Readable.from([decryptFile(stored, await this.keys.byId(dataKeyIdOfFile(stored)), storagePath)]);
  }

  /**
   * Encrypts a file stored in clear before the documents were encrypted (encrypt-backfill.ts).
   * Returns false when it already was. A file missing from the storage is left to the purge.
   */
  async encryptStored(storagePath: string): Promise<boolean> {
    const stored = await this.readStored(storagePath).catch((error) => {
      if (error instanceof NotFoundException) return null;
      throw error;
    });
    if (!stored || isEncryptedFile(stored)) return false;
    await this.write(storagePath, encryptFile(stored, await this.keys.forWriting(), storagePath));
    return true;
  }

  private async readStored(storagePath: string): Promise<Buffer> {
    if (this.bucket) {
      const object = this.bucket.file(storagePath);
      const [exists] = await object.exists();
      if (!exists) throw new NotFoundException('Fichier introuvable sur le stockage');
      return (await object.download())[0];
    }
    const target = this.localPath(storagePath);
    if (!fs.existsSync(target)) throw new NotFoundException('Fichier introuvable sur le stockage');
    return fs.readFileSync(target);
  }

  /** Encrypted bytes only: their type is not the document's. */
  private async write(storagePath: string, content: Buffer): Promise<void> {
    if (this.bucket) {
      await this.bucket.file(storagePath).save(content, { contentType: 'application/octet-stream', resumable: false });
      return;
    }
    const target = this.localPath(storagePath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  }

  /**
   * Deletes every file under a folder (« patients/{id}/ »), with all their versions: the bucket
   * keeps the old versions of a file for a while, and a deleted patient must leave nothing behind.
   * Only a folder two levels deep, never the whole bucket. Returns how many objects (versions
   * included) were deleted.
   */
  async deletePrefix(prefix: string): Promise<number> {
    if (!/^[^/]+\/[^/]+\/$/.test(prefix) || prefix.includes('..')) {
      throw new Error('deletePrefix needs a folder such as patients/{id}/');
    }
    if (this.bucket) {
      const [files] = await this.bucket.getFiles({ prefix, versions: true });
      for (const file of files) await this.deleteVersion(file.name, file.metadata?.generation);
      return files.length;
    }
    const target = this.localPath(prefix);
    if (!fs.existsSync(target)) return 0;
    const count = fs.readdirSync(target, { recursive: true }).length;
    fs.rmSync(target, { recursive: true, force: true });
    return count;
  }

  /** Deletes these files, with all their versions. A file already gone is fine. */
  async deleteFiles(storagePaths: string[]): Promise<number> {
    let deleted = 0;
    for (const storagePath of storagePaths) {
      if (this.bucket) {
        const [files] = await this.bucket.getFiles({ prefix: storagePath, versions: true });
        for (const file of files.filter((f) => f.name === storagePath)) {
          await this.deleteVersion(file.name, file.metadata?.generation);
          deleted++;
        }
        continue;
      }
      const target = this.localPath(storagePath);
      if (fs.existsSync(target)) {
        fs.rmSync(target, { force: true });
        deleted++;
      }
    }
    return deleted;
  }

  /** One version of an object: the live one, or an older one the bucket keeps. */
  private async deleteVersion(name: string, generation?: string | number) {
    const file = generation === undefined ? this.bucket!.file(name) : this.bucket!.file(name, { generation });
    await file.delete({ ignoreNotFound: true });
  }

  /** Resolves a stored path inside the local folder, refusing anything that would leave it. */
  private localPath(storagePath: string): string {
    const target = path.resolve(this.localDir, storagePath);
    if (!target.startsWith(path.resolve(this.localDir) + path.sep)) {
      throw new NotFoundException('Fichier introuvable sur le stockage');
    }
    return target;
  }
}
