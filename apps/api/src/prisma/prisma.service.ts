import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

import { withFieldEncryption } from '../common/crypto/field-encryption.extension';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    super({
      // One API instance per environment, and staging and prod share one small Cloud SQL instance
      // (db-f1-micro, 25 connections): keep the pool well under it (pg's default is 10)
      adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, max: 5 }),
      log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
    // Every query of the app goes through the field encryption: the clinical texts are encrypted
    // before reaching the database and decrypted on the way back (src/common/crypto).
    return withFieldEncryption(this) as unknown as this;
  }

  async onModuleInit() {
    await this.$connect();
    this.logger.log('Database connected');
  }

  async onModuleDestroy() {
    await this.$disconnect();
    this.logger.log('Database disconnected');
  }

  async cleanDatabase() {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('cleanDatabase is not allowed in production');
    }
    const tableNames = [
      'invoice',
      'audit_log',
      'task',
      'document',
      'gp_report',
      'life_event',
      'file_entry',
      'measurement',
      'consultation',
      'formula',
      'appointment',
      'consent',
      'patient',
      'user_preferences',
      'practitioner_profile',
      'refresh_token',
      'user',
    ];
    for (const tableName of tableNames) {
      await this.$executeRawUnsafe(`TRUNCATE TABLE "${tableName}" CASCADE`);
    }
  }
}
