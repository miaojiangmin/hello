import * as Sentry from '@sentry/nextjs';

/**
 * Sentry 服务端初始化：未配置 DSN 时自动禁用，不阻塞本地与 CI 构建。
 * 关闭 PII 采集（架构 6.3）。
 */
Sentry.init({
  dsn: process.env.SENTRY_DSN || undefined,
  enabled: Boolean(process.env.SENTRY_DSN),
  tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? '0.1'),
  sendDefaultPii: false,
  beforeSend(event) {
    // 双保险：丢弃可能携带管理凭证的请求头
    if (event.request?.headers) {
      delete event.request.headers.authorization;
      delete event.request.headers.Authorization;
      delete event.request.headers.cookie;
      delete event.request.headers.Cookie;
    }
    return event;
  },
});
