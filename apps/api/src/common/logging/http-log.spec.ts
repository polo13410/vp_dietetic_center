import { Controller, Get, Module, NotFoundException, VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { LoggerModule } from 'nestjs-pino';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { httpLogOptions, requestLog, responseLog } from './http-log';

describe('HTTP log lines', () => {
  it('keep only the id and method of a request', () => {
    const line = requestLog({
      id: 7,
      method: 'GET',
      url: '/api/v1/patients/patient-uuid/invoices?search=Martine',
      headers: { cookie: '__session=secret', authorization: 'Bearer secret' },
      query: { q: 'Martine' },
      remoteAddress: '203.0.113.9',
    } as never);

    expect(line).toEqual({ id: 7, method: 'GET' });
  });

  it('keep only the status of a response, never its headers', () => {
    const line = responseLog({
      statusCode: 200,
      headers: { 'set-cookie': '__session=secret; HttpOnly' },
    } as never);

    expect(line).toEqual({ statusCode: 200 });
    expect(JSON.stringify(line)).not.toContain('secret');
  });
});

const lines: string[] = [];

// Decorators applied as calls: the specs are compiled without experimentalDecorators
class PatientsTestController {
  get() {
    return { ok: true };
  }

  missing() {
    throw new NotFoundException();
  }
}
const proto = PatientsTestController.prototype;
Get(':id')(proto, 'get', Object.getOwnPropertyDescriptor(proto, 'get')!);
Get(':id/missing')(proto, 'missing', Object.getOwnPropertyDescriptor(proto, 'missing')!);
Controller('patients')(PatientsTestController);

class TestModule {}
Module({
  imports: [LoggerModule.forRoot({ pinoHttp: [httpLogOptions, { write: (l: string) => lines.push(l) }] })],
  controllers: [PatientsTestController],
})(TestModule);

describe('request log of a Nest app', () => {
  let app: NestExpressApplication;
  let base: string;

  beforeAll(async () => {
    app = await NestFactory.create<NestExpressApplication>(TestModule, { logger: false });
    // Same prefix and versioning as main.ts
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });

  afterAll(() => app.close());

  async function logOf(path: string) {
    lines.length = 0;
    await fetch(base + path, { headers: { cookie: '__session=secret' } });
    await vi.waitFor(() => expect(lines.some((l) => l.includes('request'))).toBe(true));
    return lines.find((l) => l.includes('"responseTime"')) ?? '';
  }

  it('names the matched route template, never the URL, its ids or its query string', async () => {
    const line = await logOf('/api/v1/patients/patient-uuid?search=Martine');

    expect(JSON.parse(line)).toMatchObject({
      req: { method: 'GET' },
      res: { statusCode: 200 },
      route: '/api/v1/patients/:id',
    });
    expect(line).not.toMatch(/secret|patient-uuid|Martine/);
  });

  it('names the route of a request that failed in its handler too', async () => {
    const line = await logOf('/api/v1/patients/patient-uuid/missing');

    expect(JSON.parse(line)).toMatchObject({ res: { statusCode: 404 }, route: '/api/v1/patients/:id/missing' });
    expect(line).not.toContain('patient-uuid');
  });

  it('never logs the URL of a path no handler matches', async () => {
    const line = await logOf('/api/v1/unknown/patient-uuid');

    // Nest's own not-found catch-all pattern, not the URL
    expect(JSON.parse(line)).toMatchObject({ res: { statusCode: 404 }, route: '*path' });
    expect(line).not.toMatch(/unknown|patient-uuid/);
  });
});
