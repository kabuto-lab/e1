import type { ExecutionContext } from '@nestjs/common';
import { DevFriendlyThrottlerGuard, isRateLimitDisabled } from './rate-limit.config';

describe('DevFriendlyThrottlerGuard / isRateLimitDisabled', () => {
  const ctx = {} as ExecutionContext;

  it('disables throttling only outside production when RATE_LIMIT_DISABLED=true', () => {
    expect(isRateLimitDisabled('development', 'true')).toBe(true);
    expect(isRateLimitDisabled('test', 'true')).toBe(true);
    expect(isRateLimitDisabled('production', 'true')).toBe(false);
    expect(isRateLimitDisabled('development', 'false')).toBe(false);
    expect(isRateLimitDisabled(undefined, 'true')).toBe(true);
  });

  it('skips throttling in dev/CI even for routes with @Throttle({ limit: 10 }) overrides', async () => {
    const guard = Object.create(DevFriendlyThrottlerGuard.prototype) as DevFriendlyThrottlerGuard;
    const superSkip = jest.spyOn(Object.getPrototypeOf(DevFriendlyThrottlerGuard.prototype), 'shouldSkip');

    const prevEnv = process.env.NODE_ENV;
    const prevFlag = process.env.RATE_LIMIT_DISABLED;
    try {
      process.env.NODE_ENV = 'development';
      process.env.RATE_LIMIT_DISABLED = 'true';
      await expect(guard.shouldSkip(ctx)).resolves.toBe(true);
      expect(superSkip).not.toHaveBeenCalled();

      // В production флаг игнорируется — вызывается штатная проверка лимитов.
      process.env.NODE_ENV = 'production';
      superSkip.mockResolvedValueOnce(false);
      await expect(guard.shouldSkip(ctx)).resolves.toBe(false);
      expect(superSkip).toHaveBeenCalledTimes(1);
    } finally {
      process.env.NODE_ENV = prevEnv;
      process.env.RATE_LIMIT_DISABLED = prevFlag;
      superSkip.mockRestore();
    }
  });
});
