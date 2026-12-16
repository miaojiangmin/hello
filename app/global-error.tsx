'use client';

import Link from 'next/link';
import { useEffect } from 'react';

/** 根布局级错误兜底（自带 html/body） */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    if (!process.env.NEXT_PUBLIC_SENTRY_DSN) return;
    void import('@sentry/nextjs').then((Sentry) => Sentry.captureException(error));
  }, [error]);

  return (
    <html lang="zh-CN">
      <body style={{ fontFamily: 'system-ui, sans-serif', padding: 24, background: '#f8fafc' }}>
        <main style={{ maxWidth: 480, margin: '40px auto', textAlign: 'center' }}>
          <h1 style={{ fontSize: 18 }}>服务暂时不可用</h1>
          <p style={{ fontSize: 14, color: '#64748b', marginTop: 8 }}>
            请稍后重试；如持续失败，请稍后再访问或联系发起人。
          </p>
          <div style={{ marginTop: 24, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <button
              type="button"
              onClick={reset}
              style={{
                minHeight: 44,
                borderRadius: 12,
                border: '1px solid #e2e8f0',
                background: '#fff',
                cursor: 'pointer',
              }}
            >
              重试
            </button>
            <Link
              href="/"
              style={{
                minHeight: 44,
                lineHeight: '44px',
                borderRadius: 12,
                background: '#2563eb',
                color: '#fff',
                textDecoration: 'none',
              }}
            >
              返回首页
            </Link>
          </div>
        </main>
      </body>
    </html>
  );
}
