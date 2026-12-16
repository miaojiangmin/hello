import { describe, expect, it } from 'vitest';
import { createMemoryRateLimiter } from '@/server/rate-limit';

describe('内存限频（ADR-006）', () => {
  it('窗口内超过限制被拒绝并给出 Retry-After', () => {
    const limiter = createMemoryRateLimiter();
    const now = 1_000_000;
    expect(limiter.consume('k', 3, 60_000, now).allowed).toBe(true);
    expect(limiter.consume('k', 3, 60_000, now + 1).allowed).toBe(true);
    const third = limiter.consume('k', 3, 60_000, now + 2);
    expect(third.allowed).toBe(true);
    expect(third.remaining).toBe(0);

    const blocked = limiter.consume('k', 3, 60_000, now + 3);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(blocked.retryAfterSeconds).toBeLessThanOrEqual(60);
  });

  it('窗口结束后重新计数', () => {
    const limiter = createMemoryRateLimiter();
    expect(limiter.consume('k', 1, 1000, 0).allowed).toBe(true);
    expect(limiter.consume('k', 1, 1000, 500).allowed).toBe(false);
    expect(limiter.consume('k', 1, 1000, 1000).allowed).toBe(true);
  });

  it('不同 key 互不影响', () => {
    const limiter = createMemoryRateLimiter();
    expect(limiter.consume('a', 1, 1000, 0).allowed).toBe(true);
    expect(limiter.consume('a', 1, 1000, 0).allowed).toBe(false);
    expect(limiter.consume('b', 1, 1000, 0).allowed).toBe(true);
  });

  it('reset 清空计数', () => {
    const limiter = createMemoryRateLimiter();
    limiter.consume('k', 1, 1000, 0);
    expect(limiter.size()).toBe(1);
    limiter.reset();
    expect(limiter.size()).toBe(0);
    expect(limiter.consume('k', 1, 1000, 0).allowed).toBe(true);
  });
});
