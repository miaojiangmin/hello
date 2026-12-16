/**
 * 设备标识：用于"同设备默认限投一次"（ADR-004）。
 * 前端优先生成 localStorage UUID，并通过 X-Device-Id 头发送；
 * 服务端在缺失时回退到 HttpOnly 的 vs_did Cookie。
 */

import { DEVICE_ID_HEADER } from './constants';

const DEVICE_STORAGE_KEY = 'vs_did';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string | null | undefined): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value);
}

function randomUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // 极老浏览器兜底：非安全上下文时 crypto.randomUUID 可能不存在
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** 读取或创建设备 ID（仅浏览器） */
export function getDeviceId(): string {
  if (typeof window === 'undefined') return '';
  try {
    const existing = window.localStorage.getItem(DEVICE_STORAGE_KEY);
    if (isUuid(existing)) return existing;
    const created = randomUuid();
    window.localStorage.setItem(DEVICE_STORAGE_KEY, created);
    return created;
  } catch {
    // 隐私模式下 localStorage 可能不可写，返回一次性 ID
    return randomUuid();
  }
}

export function deviceHeaders(): Record<string, string> {
  const id = getDeviceId();
  return id ? { [DEVICE_ID_HEADER]: id } : {};
}

export function newUuid(): string {
  return randomUuid();
}
