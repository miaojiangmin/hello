'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { APP_NAME } from '@/lib/constants';

/** 路由级错误边界：不展示原始报错，只提供可执行的下一步（AC-10） */
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // 动态加载 Sentry：未配置 DSN 时不产生任何额外首屏 JS
    if (!process.env.NEXT_PUBLIC_SENTRY_DSN) return;
    void import('@sentry/nextjs').then((Sentry) => Sentry.captureException(error));
  }, [error]);

  return (
    <main className="flex flex-1 flex-col pt-8">
      <div className="card p-6 text-center">
        <h1 className="text-lg font-semibold">页面出了点问题</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-500">
          请重试；如果仍然失败，可以返回首页重新开始。你的填写内容不会被提交两次。
        </p>
        {error.digest ? (
          <p className="mt-2 text-xs text-ink-300">问题编号：{error.digest}</p>
        ) : null}
        <div className="mt-6 flex flex-col gap-2">
          <button type="button" className="btn-primary w-full" onClick={reset}>
            重试
          </button>
          <Link href="/" className="btn-secondary w-full">
            返回首页
          </Link>
        </div>
      </div>
      <p className="mt-4 text-center text-xs text-ink-300">{APP_NAME}</p>
    </main>
  );
}
