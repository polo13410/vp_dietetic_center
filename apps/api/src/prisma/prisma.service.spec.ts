import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PrismaService } from './prisma.service';

describe('PrismaService start-up', () => {
  const url = process.env.DATABASE_URL;
  afterEach(() => {
    process.env.DATABASE_URL = url;
    vi.restoreAllMocks();
  });

  it('boots and says the database is unreachable instead of connected, without the password', async () => {
    // Nothing listens on port 1: the connection is refused at once
    process.env.DATABASE_URL = 'postgresql://user:s3cret@127.0.0.1:1/db';
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const prisma = new PrismaService();

    await prisma.onModuleInit();
    await vi.waitFor(() => expect(error).toHaveBeenCalledWith(expect.stringMatching(/^Database unreachable: .*Can't reach database server/)));

    expect(log).not.toHaveBeenCalledWith('Database connected');
    expect(JSON.stringify(error.mock.calls)).not.toContain('s3cret');
    await prisma.$disconnect();
  });

  it.runIf(process.env.TEST_DATABASE_URL)('says the database is connected once it answers', async () => {
    process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const prisma = new PrismaService();

    await prisma.onModuleInit();
    await vi.waitFor(() => expect(log).toHaveBeenCalledWith('Database connected'));
    await prisma.$disconnect();
  });
});
