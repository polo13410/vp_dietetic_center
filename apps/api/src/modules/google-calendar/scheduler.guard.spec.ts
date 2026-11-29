import { ForbiddenException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { SchedulerGuard } from './scheduler.guard';

const INVOKER = 'calendar-sync@vp-dietetic-center.iam.gserviceaccount.com';
const AUDIENCE = 'https://vp-api-staging.a.run.app';

const contextWith = (authorization?: string) =>
  ({ switchToHttp: () => ({ getRequest: () => ({ headers: authorization ? { authorization } : {} }) }) }) as any;
const configWith = (googleCalendar: object) => ({ get: vi.fn(() => googleCalendar) }) as any;

describe('SchedulerGuard', () => {
  let guard: SchedulerGuard;
  let verifyIdToken: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    guard = new SchedulerGuard(configWith({ schedulerInvoker: INVOKER, schedulerAudience: AUDIENCE }));
    verifyIdToken = vi.fn().mockResolvedValue({ getPayload: () => ({ email: INVOKER, email_verified: true }) });
    (guard as any).client.verifyIdToken = verifyIdToken;
  });

  it("lets Cloud Scheduler's signed token through", async () => {
    expect(await guard.canActivate(contextWith('Bearer oidc-token'))).toBe(true);
    expect(verifyIdToken).toHaveBeenCalledWith({ idToken: 'oidc-token', audience: AUDIENCE });
  });

  it('refuses another service account, a forged or missing token', async () => {
    verifyIdToken.mockResolvedValueOnce({ getPayload: () => ({ email: 'other@x.iam.gserviceaccount.com', email_verified: true }) });
    await expect(guard.canActivate(contextWith('Bearer oidc-token'))).rejects.toThrow(ForbiddenException);

    verifyIdToken.mockRejectedValueOnce(new Error('Invalid token signature'));
    await expect(guard.canActivate(contextWith('Bearer forged'))).rejects.toThrow(ForbiddenException);

    await expect(guard.canActivate(contextWith())).rejects.toThrow(ForbiddenException);
    await expect(guard.canActivate(contextWith('Basic abc'))).rejects.toThrow(ForbiddenException);
  });

  it('refuses everything when the scheduler is not configured', async () => {
    guard = new SchedulerGuard(configWith({ schedulerInvoker: '', schedulerAudience: '' }));
    await expect(guard.canActivate(contextWith('Bearer oidc-token'))).rejects.toThrow(ForbiddenException);
  });
});
