import * as Sentry from '@sentry/nextjs';

/**
 * Next.js instrumentation 入口：
 * 1. 按运行时初始化 Sentry；
 * 2. 启动即校验环境变量（缺项直接失败，避免生产带病启动）。
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    await import('./sentry.server.config');
  }
  if (process.env.NEXT_RUNTIME === 'edge') {
    await import('./sentry.edge.config');
  }
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { assertServerConfig } = await import('./src/server/config');
    assertServerConfig();
  }
}

export const onRequestError = Sentry.captureRequestError;
