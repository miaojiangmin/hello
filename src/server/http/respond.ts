/**
 * 统一响应封装（架构 3.3-2、5.1）。
 * 所有 /api 响应都带 requestId 与 Cache-Control: no-store。
 */

import { NextResponse } from 'next/server';
import * as Sentry from '@sentry/nextjs';
import type { ApiErrorBody } from '@/lib/types';
import { logger } from '../logger';
import { ApiError, isApiError } from './errors';

export interface ResponseCookie {
  name: string;
  value: string;
  path: string;
  maxAge?: number;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: 'lax' | 'strict' | 'none';
}

export interface RespondOptions {
  status?: number;
  requestId: string;
  cookies?: ResponseCookie[];
  headers?: Record<string, string>;
}

function baseHeaders(requestId: string, extra?: Record<string, string>): Headers {
  const headers = new Headers({
    'Cache-Control': 'no-store',
    'X-Request-Id': requestId,
  });
  if (extra) {
    for (const [key, value] of Object.entries(extra)) headers.set(key, value);
  }
  return headers;
}

export function jsonOk<T>(data: T, options: RespondOptions): NextResponse {
  const response = NextResponse.json(data, {
    status: options.status ?? 200,
    headers: baseHeaders(options.requestId, options.headers),
  });
  for (const cookie of options.cookies ?? []) {
    response.cookies.set({
      name: cookie.name,
      value: cookie.value,
      path: cookie.path,
      maxAge: cookie.maxAge,
      httpOnly: cookie.httpOnly ?? true,
      secure: cookie.secure ?? process.env.NODE_ENV === 'production',
      sameSite: cookie.sameSite ?? 'lax',
    });
  }
  return response;
}

export function emptyOk(options: RespondOptions): NextResponse {
  return new NextResponse(null, {
    status: options.status ?? 204,
    headers: baseHeaders(options.requestId, options.headers),
  });
}

export function jsonError(error: unknown, requestId: string): NextResponse {
  if (isApiError(error)) {
    const body: ApiErrorBody = {
      error: {
        code: error.code,
        message: error.message,
        requestId,
        ...(error.fields ? { fields: error.fields } : {}),
      },
    };
    return NextResponse.json(body, {
      status: error.status,
      headers: baseHeaders(requestId, error.headers),
    });
  }

  logger.error({ requestId, err: error }, 'unhandled api error');
  try {
    Sentry.captureException(error, { tags: { requestId } });
  } catch {
    // 监控失败不影响响应
  }
  const body: ApiErrorBody = {
    error: { code: 'INTERNAL', message: '服务暂时不可用，请稍后重试', requestId },
  };
  return NextResponse.json(body, { status: 500, headers: baseHeaders(requestId) });
}

export interface ApiHandlerContext<TParams> {
  params: Promise<TParams>;
  requestId: string;
}

type RouteHandler<TParams> = (
  request: Request,
  context: { params: Promise<TParams> },
) => Promise<Response>;

/** 包裹路由处理器：注入 requestId、统一异常映射与耗时日志 */
export function withApi<TParams extends Record<string, string>>(
  handler: (request: Request, context: ApiHandlerContext<TParams>) => Promise<Response>,
): RouteHandler<TParams> {
  return async (request, context) => {
    const requestId = `r_${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}`;
    const startedAt = Date.now();
    try {
      const response = await handler(request, { params: context.params, requestId });
      logger.info(
        {
          requestId,
          method: request.method,
          path: new URL(request.url).pathname,
          status: response.status,
          durationMs: Date.now() - startedAt,
        },
        'api request',
      );
      return response;
    } catch (error) {
      const response = jsonError(error, requestId);
      logger.warn(
        {
          requestId,
          method: request.method,
          path: new URL(request.url).pathname,
          status: response.status,
          code: error instanceof ApiError ? error.code : 'INTERNAL',
          durationMs: Date.now() - startedAt,
        },
        'api request failed',
      );
      return response;
    }
  };
}
