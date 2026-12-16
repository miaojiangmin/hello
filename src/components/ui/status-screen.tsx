import Link from 'next/link';
import type { ReactNode } from 'react';

interface StatusScreenProps {
  title: string;
  message: string;
  /** 附加说明，如截止时间 */
  detail?: ReactNode;
  children?: ReactNode;
}

/** 统一异常/状态页（产品 4.3-⑤）：不暴露内部错误，只给出可执行的下一步 */
export function StatusScreen({ title, message, detail, children }: StatusScreenProps) {
  return (
    <div className="card mt-8 p-6 text-center">
      <h1 className="text-lg font-semibold">{title}</h1>
      <p className="mt-2 text-sm leading-relaxed text-ink-500">{message}</p>
      {detail ? <div className="mt-3 text-sm text-ink-700">{detail}</div> : null}
      <div className="mt-6 flex flex-col gap-2">
        {children ?? (
          <Link href="/" className="btn-secondary w-full">
            返回首页
          </Link>
        )}
      </div>
    </div>
  );
}
