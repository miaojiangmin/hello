import type { Metadata } from 'next';
import Link from 'next/link';
import { ShareView } from '@/components/share/share-view';
import { APP_NAME } from '@/lib/constants';

export const metadata: Metadata = {
  title: '分享投票',
  robots: { index: false, follow: false },
};

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function SharePage({ params }: PageProps) {
  const { id } = await params;
  return (
    <main className="flex flex-1 flex-col">
      <div className="flex items-center justify-between py-4">
        <Link href="/" className="text-sm text-ink-500">
          {APP_NAME}
        </Link>
        <span className="text-xs text-ink-300">分享页</span>
      </div>
      <ShareView id={id} />
    </main>
  );
}
