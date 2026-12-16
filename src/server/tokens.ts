/**
 * slug / 管理 token / 哈希与 Cookie 签名（架构 6.1、6.2、ADR-003、ADR-004）。
 * 明文管理 token 只在创建响应中出现一次，库中仅存 HMAC 哈希。
 */

import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { ADMIN_TOKEN_BYTES, SLUG_LENGTH } from '@/lib/constants';
import { getConfig } from './config';

const BASE62_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const BASE62_LENGTH = BASE62_ALPHABET.length;

/**
 * 生成定长 Base62 随机串（拒绝采样保证均匀分布）。
 */
export function generateSlug(length: number = SLUG_LENGTH): string {
  let result = '';
  while (result.length < length) {
    const bytes = randomBytes(length * 2);
    for (const byte of bytes) {
      // 拒绝采样：只接受 < 248（62 * 4），避免取模偏差
      if (byte >= BASE62_LENGTH * 4) continue;
      result += BASE62_ALPHABET[byte % BASE62_LENGTH];
      if (result.length === length) break;
    }
  }
  return result;
}

/** 32 字节 CSPRNG → base64url（43 字符，256 bit） */
export function generateAdminToken(): string {
  return randomBytes(ADMIN_TOKEN_BYTES).toString('base64url');
}

function hmacHex(key: string, message: string): string {
  return createHmac('sha256', key).update(message).digest('hex');
}

/** 管理 token 只存哈希：HMAC-SHA256(APP_SECRET, "admin:" + token) */
export function hashAdminToken(token: string): string {
  return hmacHex(getConfig().APP_SECRET, `admin:${token}`);
}

/** 同设备去重键：HMAC(APP_SECRET, "dedupe:{pollId}:{deviceId}") */
export function dedupeKeyFor(pollId: string, deviceId: string): string {
  return hmacHex(getConfig().APP_SECRET, `dedupe:${pollId}:${deviceId}`);
}

/** ip / ua 哈希：SHA-256(HASH_SALT + 前缀 + 原值)，与 APP_SECRET 分离便于轮换 */
export function sha256WithSalt(namespace: 'ip' | 'ua', value: string): string {
  return createHash('sha256')
    .update(`${getConfig().HASH_SALT}:${namespace}:${value}`)
    .digest('hex');
}

function sign(namespace: string, value: string): string {
  return createHmac('sha256', getConfig().APP_SECRET)
    .update(`${namespace}:${value}`)
    .digest('base64url')
    .slice(0, 22);
}

export function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/** 提交完成 Cookie 值：`submissionId.signature` */
export function buildDoneCookieValue(slug: string, submissionId: string): string {
  return `${submissionId}.${sign(`done:${slug}`, submissionId)}`;
}

/** 校验并取出 submissionId，失败返回 null */
export function parseDoneCookieValue(slug: string, raw: string | undefined | null): string | null {
  if (!raw) return null;
  const index = raw.lastIndexOf('.');
  if (index <= 0) return null;
  const submissionId = raw.slice(0, index);
  const signature = raw.slice(index + 1);
  if (!submissionId || !signature) return null;
  const expected = sign(`done:${slug}`, submissionId);
  return safeEqual(signature, expected) ? submissionId : null;
}
