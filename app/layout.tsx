import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { APP_NAME } from '@/lib/constants';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: `${APP_NAME} · 30 秒发起一个投票`,
    template: `%s · ${APP_NAME}`,
  },
  description: '免登录发起投票与问卷，一条链接发到群里，手机点开就能投，结果自动统计。',
  robots: { index: true, follow: true },
  icons: { icon: '/favicon.svg' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#ffffff',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>
        <div className="mx-auto flex min-h-dvh w-full max-w-xl flex-col px-4 pb-10">
          {children}
        </div>
      </body>
    </html>
  );
}
