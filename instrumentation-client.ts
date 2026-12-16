/**
 * 客户端错误监控初始化。
 *
 * 注意：这里不能静态 `import '@sentry/nextjs'`，否则 SDK 会进入所有页面的首屏 JS
 * （填写页首屏预算 ≤200KB，产品 6.2）。未配置 NEXT_PUBLIC_SENTRY_DSN 时完全不加载；
 * 配置后延迟到浏览器空闲再动态加载，不阻塞首屏交互。
 */
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
  const init = () => {
    void import('@sentry/nextjs').then((Sentry) => {
      Sentry.init({
        dsn,
        enabled: true,
        tracesSampleRate: Number(process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE ?? '0.05'),
        sendDefaultPii: false,
      });
    });
  };
  if (typeof window !== 'undefined') {
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(init, { timeout: 3000 });
    } else {
      setTimeout(init, 1500);
    }
  }
}
