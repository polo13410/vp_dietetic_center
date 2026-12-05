import { Module } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';

import { DataKeys, wrapperFromEnv } from '../../common/crypto/data-keys';
import { PrismaService } from '../../prisma/prisma.service';

import { DocumentsController } from './documents.controller';
import { DocumentsService } from './documents.service';
import { StorageService } from './storage.service';

@Module({
  imports: [
    MulterModule.register({ storage: memoryStorage() }),
  ],
  controllers: [DocumentsController],
  providers: [
    DocumentsService,
    StorageService,
    // The data keys of the field encryption, for the files (KMS_KEY_NAME, local key in development)
    { provide: DataKeys, useFactory: (prisma: PrismaService) => new DataKeys(prisma, wrapperFromEnv()), inject: [PrismaService] },
  ],
  exports: [StorageService],
})
export class DocumentsModule {}
