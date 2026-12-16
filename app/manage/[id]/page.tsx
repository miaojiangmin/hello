import type { Metadata } from 'next';
import Link from 'next/link';
import { ManageView } from '@/components/manage/manage-view';
import { APP_NAME } from '@/lib/constants';

export const metadata: Metadata = {
  title: '管理投票',
  robots: { index: false, follow: false },
};

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function ManagePage({ params }: PageProps) {
  const { id } = await params;
  return (
    <main className="flex flex-1 flex-col">
      <div className="flex items-center justify-between py-4">
        <Link href="/" className="text-sm text-ink-500">
          {APP_NAME}
        </Link>
        <span className="text-xs text-ink-300">管理页</span>
      </div>
      <ManageView id={id} />
    </main>
  );
}
