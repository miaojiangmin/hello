/** 前端 fetch 封装：统一错误映射（架构 7.1 src/lib/api-client.ts） */

import type { ApiErrorBody, ApiErrorField } from './types';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields: ApiErrorField[];
  readonly requestId: string;

  constructor(status: number, code: string, message: string, fields: ApiErrorField[] = [], requestId = '') {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.requestId = requestId;
  }

  fieldMessage(pathPrefix: string): string | undefined {
    return this.fields.find((field) => field.path.startsWith(pathPrefix))?.message;
  }
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  token?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export async function apiFetch<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...options.headers,
  };
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers.Authorization = `Bearer ${options.token}`;

  let response: Response;
  try {
    response = await fetch(path, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: options.signal,
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiClientError(0, 'NETWORK_ERROR', '网络异常，请检查网络后重试');
  }

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const body = parsed as ApiErrorBody | null;
    const error = body?.error;
    throw new ApiClientError(
      response.status,
      error?.code ?? 'INTERNAL',
      error?.message ?? '服务暂时不可用，请稍后重试',
      error?.fields ?? [],
      error?.requestId ?? '',
    );
  }

  return parsed as T;
}

/** 漏斗事件：优先 sendBeacon，失败静默（架构 5.12） */
export function sendEvent(
  name: string,
  pollId?: string | null,
  props?: Record<string, unknown>,
): void {
  if (typeof window === 'undefined') return;
  const payload = JSON.stringify({ name, pollId: pollId ?? undefined, props });
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([payload], { type: 'application/json' });
      if (navigator.sendBeacon('/api/events', blob)) return;
    }
    void fetch('/api/events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    // 埋点失败不影响业务
  }
}
