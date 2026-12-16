'use client';

import { useEffect, useState } from 'react';
import { formatDateTime, formatLocalDateTime } from '@/lib/time';

/**
 * 时间展示：首屏用服务端一致的东八区文本避免水合不匹配，
 * 挂载后切换为浏览器本地时区（产品 5.4：前端按浏览器时区展示）。
 */
export function LocalTime({ iso, className }: { iso: string; className?: string }) {
  const [text, setText] = useState<string>(() => formatDateTime(iso));

  useEffect(() => {
    setText(formatLocalDateTime(iso));
  }, [iso]);

  return (
    <time dateTime={iso} className={className}>
      {text}
    </time>
  );
}
