/**
 * 内存限频（ADR-006）：固定窗口计数 + LRU 上限，P1 可整体替换为 Redis 实现。
 * 进程重启计数清零，属于 P0 已接受的行为。
 */

import { getConfig } from './config';

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** 超出限制时建议的重试等待秒数 */
  retryAfterSeconds: number;
}

export interface RateLimiter {
  consume(key: string, limit: number, windowMs: number, now?: number): RateLimitResult;
  reset(): void;
  size(): number;
}

interface Bucket {
  count: number;
  windowStart: number;
}

const MAX_KEYS = 100_000;
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;

export function createMemoryRateLimiter(): RateLimiter {
  const buckets = new Map<string, Bucket>();
  let lastCleanup = 0;

  function cleanup(now: number, windowMs: number) {
    if (now - lastCleanup < CLEANUP_INTERVAL_MS) return;
    lastCleanup = now;
    for (const [key, bucket] of buckets) {
      if (now - bucket.windowStart > windowMs) buckets.delete(key);
    }
  }

  return {
    consume(key, limit, windowMs, now = Date.now()) {
      cleanup(now, windowMs);
      const existing = buckets.get(key);
      if (!existing || now - existing.windowStart >= windowMs) {
        if (buckets.size >= MAX_KEYS) {
          // LRU 近似：删除最早插入的一条，防止内存无限增长
          const oldest = buckets.keys().next();
          if (!oldest.done) buckets.delete(oldest.value);
        }
        buckets.set(key, { count: 1, windowStart: now });
        return { allowed: true, limit, remaining: Math.max(limit - 1, 0), retryAfterSeconds: 0 };
      }
      const retryAfterSeconds = Math.max(1, Math.ceil((existing.windowStart + windowMs - now) / 1000));
      if (existing.count >= limit) {
        return { allowed: false, limit, remaining: 0, retryAfterSeconds };
      }
      existing.count += 1;
      buckets.set(key, existing);
      return {
        allowed: true,
        limit,
        remaining: Math.max(limit - existing.count, 0),
        retryAfterSeconds: 0,
      };
    },
    reset() {
      buckets.clear();
    },
    size() {
      return buckets.size;
    },
  };
}

/** 全局单例（在 globalThis 上挂载，避免开发热更新产生多份计数） */
const globalForLimiter = globalThis as unknown as { __rateLimiter?: RateLimiter };

export const rateLimiter: RateLimiter =
  globalForLimiter.__rateLimiter ?? createMemoryRateLimiter();

if (process.env.NODE_ENV !== 'production') {
  globalForLimiter.__rateLimiter = rateLimiter;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export type RateLimitScope = 'create' | 'submitMinute' | 'submitDay' | 'events';

export function consumeRateLimit(scope: RateLimitScope, key: string, now?: number): RateLimitResult {
  const config = getConfig();
  switch (scope) {
    case 'create':
      return rateLimiter.consume(`create:${key}`, config.RATE_LIMIT_CREATE_PER_HOUR, HOUR, now);
    case 'submitMinute':
      return rateLimiter.consume(
        `submit:m:${key}`,
        config.RATE_LIMIT_SUBMIT_PER_MIN,
        MINUTE,
        now,
      );
    case 'submitDay':
      return rateLimiter.consume(`submit:d:${key}`, config.RATE_LIMIT_SUBMIT_PER_DAY, DAY, now);
    case 'events':
      return rateLimiter.consume(`events:${key}`, config.RATE_LIMIT_EVENTS_PER_MIN, MINUTE, now);
  }
}
