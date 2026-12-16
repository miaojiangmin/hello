import type { Metadata } from 'next';
import Link from 'next/link';
import { ResultsClient } from '@/components/results/results-client';
import { APP_NAME } from '@/lib/constants';
import { isValidSlug } from '@/server/validation/schemas';
import { StatusScreen } from '@/components/ui/status-screen';

export const metadata: Metadata = {
  title: '结果',
  robots: { index: false, follow: false },
};

interface PageProps {
  params: Promise<{ slug: string }>;
}

export default async function ParticipantResultsPage({ params }: PageProps) {
  const { slug } = await params;

  return (
    <main className="flex flex-1 flex-col">
      <div className="flex items-center justify-between py-4">
        <Link href="/" className="text-sm text-ink-500">
          {APP_NAME}
        </Link>
        <Link href={`/v/${slug}`} className="text-sm text-ink-500">
          去填写
        </Link>
      </div>

      {isValidSlug(slug) ? (
        <ResultsClient slug={slug} />
      ) : (
        <StatusScreen title="链接无效" message="链接不存在或已失效，请向发起人确认。" />
      )}
    </main>
  );
}
