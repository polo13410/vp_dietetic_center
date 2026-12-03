import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type { Readable } from 'stream';

import { Storage } from '@google-cloud/storage';
import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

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
 */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private readonly bucket;
  private readonly localDir: string;

  constructor(config: ConfigService) {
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
    if (this.bucket) {
      await this.bucket.file(storagePath).save(file.buffer, {
        contentType: file.mimetype,
        resumable: false,
      });
    } else {
      const target = this.localPath(storagePath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, file.buffer);
    }
    return { storagePath, sizeBytes: file.size, mimeType: file.mimetype };
  }

  /** The file's content, to stream to the client. */
  async read(storagePath: string): Promise<Readable> {
    if (this.bucket) {
      const object = this.bucket.file(storagePath);
      const [exists] = await object.exists();
      if (!exists) throw new NotFoundException('Fichier introuvable sur le stockage');
      return object.createReadStream();
    }
    const target = this.localPath(storagePath);
    if (!fs.existsSync(target)) throw new NotFoundException('Fichier introuvable sur le stockage');
    return fs.createReadStream(target);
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
