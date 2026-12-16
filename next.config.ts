import type { NextConfig } from 'next';
import { withSentryConfig } from '@sentry/nextjs';

/**
 * 安全响应头（架构 6.6）。
 * CSP 的 script-src 保留 'unsafe-inline'：Next 的内联 bootstrap 脚本需要，
 * 收紧到 nonce 作为 P1 事项，先在预发验证。
 */
const securityHeaders = [
  {
    key: 'Content-Security-Policy',
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data:",
      "font-src 'self' data:",
      "connect-src 'self' https://*.sentry.io",
      "object-src 'none'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
      "form-action 'self'",
    ].join('; '),
  },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Permissions-Policy', value: 'geolocation=(), camera=(), microphone=()' },
  { key: 'X-Frame-Options', value: 'DENY' },
];

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  compress: true,
  reactStrictMode: true,
  serverExternalPackages: ['pino', '@prisma/client'],
  // 分享页必须实时反映状态，禁用所有缓存
  experimental: {
    optimizePackageImports: ['qrcode'],
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

/**
 * Sentry 接入：未配置 SENTRY_DSN 时仅禁用上报，不影响构建与运行。
 * 关闭 source map 上传，避免在无凭据环境阻塞构建。
 */
const configWithSentry = withSentryConfig(nextConfig, {
  silent: true,
  telemetry: false,
  disableLogger: true,
  sourcemaps: { disable: true },
  authToken: process.env.SENTRY_AUTH_TOKEN,
});

export default configWithSentry;
