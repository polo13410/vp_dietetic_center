import { HttpStatus, NotFoundException, RequestMethod, UnauthorizedException } from '@nestjs/common';
import { HTTP_CODE_METADATA, METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ROLES_KEY } from '../../common/decorators/roles.decorator';

import { AuditController } from './audit.controller';
import { AUDITED_KEY } from './audited.decorator';
import { SignalsService } from './signals.service';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const now = new Date('2026-12-10T10:00:00Z');

// Three failed codes within an hour: a failed_2fa (high) signal for u1
const fails = [0, 1, 2].map((i) => ({
  id: `f${i}`,
  userId: 'u1',
  action: 'LOGIN_FAILED',
  entity: 'session',
  patientId: null,
  ipAddress: '10.0.0.1',
  userAgent: null,
  deviceId: null,
  createdAt: new Date(now.getTime() - 2 * HOUR + i * 60_000),
}));
const failedKey = `failed_2fa:u1:${fails[0].createdAt.toISOString()}`;
// A change of account: an account_change (info) signal
const accountChange = { ...fails[0], id: 'c1', action: 'UPDATE', entity: 'user', createdAt: new Date(now.getTime() - HOUR) };

function prismaMock(events: unknown[], acks: string[] = []) {
  return {
    auditLog: {
      findMany: vi.fn(async (args: { where: { entity?: string; OR?: unknown } }) => {
        if (args.where.entity === 'security_signal') return acks.map((entityId) => ({ entityId }));
        if (args.where.OR) return [];
        return events;
      }),
      // by userId: the first entry (under 14 days of history, so the "unusual" rules stay silent); else the baseline's devices
      groupBy: vi.fn(async (args: { by: string[] }) =>
        args.by.length === 1 ? [{ userId: 'u1', _min: { createdAt: new Date(now.getTime() - DAY) } }] : [],
      ),
      count: vi.fn().mockResolvedValue(45),
      create: vi.fn(),
    },
    user: { findMany: vi.fn().mockResolvedValue([{ id: 'u1', firstName: 'Ana', lastName: 'Lys' }]) },
    $queryRaw: vi.fn().mockResolvedValue([]),
  };
}

describe('SignalsService', () => {
  let prisma: ReturnType<typeof prismaMock>;
  const audit = { log: vi.fn() };
  const auth = { checkSecondFactor: vi.fn() };
  const by = { id: 'admin', deviceId: 'd1' };
  const make = (events: unknown[], acks: string[] = []) => {
    prisma = prismaMock(events, acks);
    return new SignalsService(prisma as any, audit as any, auth as any);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ now, toFake: ['Date'] });
  });

  it('reads the events of the last 7 days and the baseline of the 90 days before', async () => {
    await make(fails).list();
    expect(prisma.auditLog.findMany.mock.calls[0][0]).toMatchObject({ where: { createdAt: { gte: new Date(now.getTime() - 7 * DAY) } } });
    const baseline = prisma.auditLog.groupBy.mock.calls.find((c) => c[0].by.length > 1)![0] as any;
    expect(baseline.by).toEqual(['userId', 'deviceId', 'userAgent', 'ipAddress']);
    expect(baseline.where).toMatchObject({
      userId: { in: ['u1'] },
      createdAt: { gte: new Date(now.getTime() - 97 * DAY), lt: new Date(now.getTime() - 7 * DAY) },
    });
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(2);
  });

  it('marks an acknowledged signal and leaves it out of the count', async () => {
    const service = make([...fails, accountChange], [failedKey]);
    const list = await service.list();
    expect(list.find((s) => s.key === failedKey)).toMatchObject({
      rule: 'failed_2fa',
      acknowledged: true,
      user: { id: 'u1', firstName: 'Ana', lastName: 'Lys' },
    });
    expect(list.map((s) => s.level)).toEqual(['high', 'info']);
    await expect(service.count()).resolves.toBe(0);
    await expect(make(fails).count()).resolves.toBe(1);
  });

  it('refuses to acknowledge a key that is not a current signal, without writing', async () => {
    await expect(make(fails).acknowledge('failed_2fa:u1:old', '123456', by)).rejects.toThrow(NotFoundException);
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('asks for a code on a high or review signal, without writing', async () => {
    await expect(make(fails).acknowledge(failedKey, undefined, by)).rejects.toThrow(UnauthorizedException);
    expect(auth.checkSecondFactor).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('logs a wrong code as LOGIN_FAILED, then refuses', async () => {
    auth.checkSecondFactor.mockRejectedValueOnce(new UnauthorizedException('Code incorrect.'));
    await expect(make(fails).acknowledge(failedKey, '000000', by, '10.0.0.9', 'UA')).rejects.toThrow(UnauthorizedException);
    expect(audit.log).toHaveBeenCalledTimes(1);
    expect(audit.log).toHaveBeenCalledWith({
      userId: 'admin',
      action: 'LOGIN_FAILED',
      entity: 'security_signal',
      entityId: failedKey,
      ipAddress: '10.0.0.9',
      userAgent: 'UA',
      deviceId: 'd1',
    });
  });

  it('does not trace an error that is not a wrong code', async () => {
    auth.checkSecondFactor.mockRejectedValueOnce(new Error('database down'));
    await expect(make(fails).acknowledge(failedKey, '123456', by)).rejects.toThrow('database down');
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('writes nothing for a signal already acknowledged', async () => {
    await make(fails, [failedKey]).acknowledge(failedKey, '123456', by);
    expect(auth.checkSecondFactor).not.toHaveBeenCalled();
    expect(audit.log).not.toHaveBeenCalled();
  });

  it('acknowledges with a right code', async () => {
    await make(fails).acknowledge(failedKey, '123456', by, '10.0.0.9', 'UA');
    expect(auth.checkSecondFactor).toHaveBeenCalledWith('admin', '123456');
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'UPDATE', entity: 'security_signal', entityId: failedKey }));
  });

  it('acknowledges an info without a code', async () => {
    await make([accountChange]).acknowledge('account_change:c1', undefined, by);
    expect(auth.checkSecondFactor).not.toHaveBeenCalled();
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'UPDATE', entityId: 'account_change:c1' }));
  });

  it('reads the history of acknowledgements and session cut-offs, 20 a page', async () => {
    const service = make([]);
    prisma.auditLog.findMany.mockResolvedValueOnce([
      {
        id: 'a1',
        createdAt: now,
        action: 'UPDATE',
        entity: 'session',
        entityId: 'u2',
        user: { id: 'admin', firstName: 'Bea', lastName: 'Roy' },
        ipAddress: '10.0.0.9',
        userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120 Safari/537',
      },
    ]);
    const result = await service.history('2026-12-01', '2026-12-10', 3);
    const args = prisma.auditLog.findMany.mock.calls[0][0];
    expect(args.where).toEqual({
      // Whole Paris days: Paris midnight of the first day to the end of the last one
      createdAt: { gte: new Date('2026-11-30T23:00:00.000Z'), lte: new Date('2026-12-10T22:59:59.999Z') },
      OR: [{ entity: 'security_signal' }, { entity: 'session', action: 'UPDATE' }],
    });
    expect(args).toMatchObject({ skip: 40, take: 20 });
    expect(result.meta).toEqual({ total: 45, page: 3, limit: 20, totalPages: 3 });
    expect(result.data).toEqual([
      {
        id: 'a1',
        createdAt: now,
        action: 'UPDATE',
        entity: 'session',
        entityId: 'u2',
        user: { id: 'admin', firstName: 'Bea', lastName: 'Roy' },
        ipAddress: '10.0.0.9',
        network: '10.0.0.0/24',
        deviceLabel: 'Chrome · Windows',
      },
    ]);
  });
});

describe('signal routes', () => {
  const proto = AuditController.prototype as unknown as Record<string, () => unknown>;
  const route = (name: string) => ({
    path: Reflect.getMetadata(PATH_METADATA, proto[name]),
    method: Reflect.getMetadata(METHOD_METADATA, proto[name]),
    audited: Reflect.getMetadata(AUDITED_KEY, proto[name]),
  });

  it.each([
    ['signalCount', 'signals/count', RequestMethod.GET],
    ['signals', 'signals', RequestMethod.GET],
    ['acknowledgeSignal', 'signals/ack', RequestMethod.POST],
    ['signalHistory', 'signals/history', RequestMethod.GET],
  ])('%s: %s, not traced by the interceptor', (name, path, method) => {
    expect(route(name)).toEqual({ path, method, audited: undefined });
  });

  it('are for admins only; the acknowledgement answers 204 and is throttled', () => {
    expect(Reflect.getMetadata(ROLES_KEY, AuditController)).toEqual(['ADMIN']);
    expect(Reflect.getMetadata(HTTP_CODE_METADATA, proto.acknowledgeSignal)).toBe(HttpStatus.NO_CONTENT);
    // A 2FA code is checked: the sign-in limit (10 a minute)
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', proto.acknowledgeSignal)).toBe(10);
  });

  it('passes the acknowledging user, the address and the device to the service', async () => {
    const signals = { acknowledge: vi.fn() };
    const controller = new AuditController({} as any, signals as any);
    const req = { ip: '10.0.0.9', headers: { 'user-agent': 'UA' } } as any;
    await controller.acknowledgeSignal({ key: 'k', code: '1' }, { id: 'admin', deviceId: 'd1' }, req);
    expect(signals.acknowledge).toHaveBeenCalledWith('k', '1', { id: 'admin', deviceId: 'd1' }, '10.0.0.9', 'UA');
  });
});
