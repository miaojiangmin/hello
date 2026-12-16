/**
 * 请求侧工具：客户端 IP、Origin 同源校验、带体积上限的 JSON 解析（架构 5.1、6.4）。
 */

import { DEVICE_ID_HEADER } from '@/lib/constants';
import { getConfig } from './config';
import { apiErrors } from './http/errors';
import { isUuid } from '@/lib/device';

/**
 * 仅当 TRUST_PROXY=true 时采信反代注入的 X-Real-IP，
 * 否则使用固定标识（Next 15 的 Route Handler 无法直接拿到 socket 地址），
 * 避免伪造头绕过限频。
 */
export function getClientIp(request: Request): string {
  const config = getConfig();
  if (!config.TRUST_PROXY) return 'direct';
  const realIp = request.headers.get('x-real-ip');
  if (realIp) return realIp.trim();
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0]!.trim();
  return 'unknown';
}

/** 写请求同源校验：Origin 头存在且与 PUBLIC_BASE_URL 不同源则拒绝 */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get('origin');
  if (!origin) return; // 非浏览器客户端（curl / 服务端调用）不强制
  let expected: string;
  try {
    expected = new URL(getConfig().PUBLIC_BASE_URL).origin;
  } catch {
    return;
  }
  let actual: string;
  try {
    actual = new URL(origin).origin;
  } catch {
    throw apiErrors.invalidOrigin();
  }
  if (actual !== expected) throw apiErrors.invalidOrigin();
}

function isJsonContentType(value: string | null): boolean {
  if (!value) return false;
  const [type] = value.split(';');
  return type?.trim().toLowerCase() === 'application/json';
}

/** 读取并解析 JSON 请求体，超过 MAX_BODY_BYTES 抛 413 */
export async function readJsonBody(request: Request): Promise<unknown> {
  const config = getConfig();
  const maxBytes = config.MAX_BODY_BYTES;

  if (!isJsonContentType(request.headers.get('content-type'))) {
    throw apiErrors.unsupportedMediaType();
  }

  const declared = request.headers.get('content-length');
  if (declared && Number(declared) > maxBytes) {
    throw apiErrors.payloadTooLarge(maxBytes);
  }

  const raw = await request.text();
  if (Buffer.byteLength(raw, 'utf8') > maxBytes) {
    throw apiErrors.payloadTooLarge(maxBytes);
  }
  if (!raw.trim()) throw apiErrors.invalidJson();

  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw apiErrors.invalidJson();
  }
}

/** 解析前端传入的设备 ID（必须是 UUID，否则视为缺失） */
export function readDeviceIdHeader(request: Request): string | null {
  const value = request.headers.get(DEVICE_ID_HEADER);
  if (value && isUuid(value)) return value.toLowerCase();
  return null;
}

/** 从 Authorization: Bearer 中提取 token */
export function readBearerToken(request: Request): string | null {
  const header = request.headers.get('authorization');
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) return null;
  const token = match[1]!.trim();
  return token.length > 0 ? token : null;
}
