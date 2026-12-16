import { describe, expect, it } from 'vitest';
import {
  buildDoneCookieValue,
  dedupeKeyFor,
  generateAdminToken,
  generateSlug,
  hashAdminToken,
  parseDoneCookieValue,
  safeEqual,
  sha256WithSalt,
} from '@/server/tokens';
import { SLUG_PATTERN } from '@/lib/constants';

describe('slug 生成（架构 6.1）', () => {
  it('默认生成 10 位 Base62', () => {
    for (let i = 0; i < 200; i += 1) {
      const slug = generateSlug();
      expect(slug).toHaveLength(10);
      expect(SLUG_PATTERN.test(slug)).toBe(true);
    }
  });

  it('大量生成不重复（碰撞概率极低）', () => {
    const set = new Set<string>();
    for (let i = 0; i < 2000; i += 1) set.add(generateSlug());
    expect(set.size).toBe(2000);
  });

  it('支持自定义长度', () => {
    expect(generateSlug(6)).toHaveLength(6);
  });
});

describe('管理 token（架构 6.2）', () => {
  it('32 字节 → 43 字符 base64url', () => {
    const token = generateAdminToken();
    expect(token).toHaveLength(43);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
  });

  it('哈希稳定且与明文无关', () => {
    const token = generateAdminToken();
    const hash = hashAdminToken(token);
    expect(hash).toHaveLength(64);
    expect(hashAdminToken(token)).toBe(hash);
    expect(hash).not.toContain(token);
    expect(hashAdminToken(`${token}x`)).not.toBe(hash);
  });

  it('safeEqual 按内容比较', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});

describe('去重键与哈希盐', () => {
  it('同设备同投票稳定，跨投票/跨设备不同', () => {
    const device = '8f14e45f-ea3d-4c1b-9a2e-6d5c4b3a2918';
    const key = dedupeKeyFor('poll-1', device);
    expect(key).toBe(dedupeKeyFor('poll-1', device));
    expect(key).not.toBe(dedupeKeyFor('poll-2', device));
    expect(key).not.toBe(dedupeKeyFor('poll-1', 'other-device'));
    expect(key).not.toContain(device);
  });

  it('ip 与 ua 命名空间隔离', () => {
    const ip = sha256WithSalt('ip', '1.2.3.4');
    expect(ip).toHaveLength(64);
    expect(ip).not.toBe(sha256WithSalt('ua', '1.2.3.4'));
    expect(ip).not.toBe(sha256WithSalt('ip', '1.2.3.5'));
  });
});

describe('提交完成 Cookie 签名', () => {
  it('签名后可验签取回 submissionId', () => {
    const value = buildDoneCookieValue('K7mQ2xR9pA', 'sub-123');
    expect(parseDoneCookieValue('K7mQ2xR9pA', value)).toBe('sub-123');
  });

  it('篡改 slug / 值 / 签名均失败', () => {
    const value = buildDoneCookieValue('K7mQ2xR9pA', 'sub-123');
    expect(parseDoneCookieValue('OtherSlug1', value)).toBeNull();
    expect(parseDoneCookieValue('K7mQ2xR9pA', 'sub-456.abc')).toBeNull();
    expect(parseDoneCookieValue('K7mQ2xR9pA', undefined)).toBeNull();
    expect(parseDoneCookieValue('K7mQ2xR9pA', '')).toBeNull();
    expect(parseDoneCookieValue('K7mQ2xR9pA', 'nodot')).toBeNull();
  });
});
