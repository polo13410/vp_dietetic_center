import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';

/** A Prisma client on the given test database (Prisma 7 connects through the pg driver adapter) */
export const testPrisma = (connectionString?: string) => new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
