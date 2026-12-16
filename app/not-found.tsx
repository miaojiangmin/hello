import Link from 'next/link';
import { APP_NAME } from '@/lib/constants';

export default function NotFound() {
  return (
    <main className="flex flex-1 flex-col pt-10">
      <div className="card p-6 text-center">
        <h1 className="text-lg font-semibold">页面不存在</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-500">
          你访问的链接不存在或已失效，请向发起人确认。
        </p>
        <div className="mt-6 flex flex-col gap-2">
          <Link href="/" className="btn-primary w-full">
            返回首页
          </Link>
          <Link href="/create" className="btn-secondary w-full">
            创建投票
          </Link>
        </div>
      </div>
      <p className="mt-4 text-center text-xs text-ink-300">{APP_NAME}</p>
    </main>
  );
}
