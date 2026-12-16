import * as Sentry from '@sentry/nextjs';

/** Edge Runtime 初始化（中间件/边缘路由），同样默认关闭 PII */
Sentry.init({
  dsn: process.env.SENTRY_DSN || undefined,
  enabled: Boolean(process.env.SENTRY_DSN),
  tracesSampleRate: Number(process.env.SENTRY_TRACES_SAMPLE_RATE ?? '0.1'),
  sendDefaultPii: false,
});
