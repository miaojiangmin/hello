import type { Metadata } from 'next';
import Link from 'next/link';
import { StatusScreen } from '@/components/ui/status-screen';
import { findPollBySlug } from '@/server/services/poll-service';
import { hasValidSubmission } from '@/server/services/submission-service';
import { isValidSlug } from '@/server/validation/schemas';
import { readSubmittedSubmissionId } from '@/server/viewer';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: '提交成功',
  robots: { index: false, follow: false },
};

interface PageProps {
  params: Promise<{ slug: string }>;
}

export default async function DonePage({ params }: PageProps) {
  const { slug } = await params;

  if (!isValidSlug(slug)) {
    return (
      <main className="pt-6">
        <StatusScreen title="链接无效" message="链接不存在或已失效，请向发起人确认。" />
      </main>
    );
  }

  const poll = await findPollBySlug(slug);
  if (!poll) {
    return (
      <main className="pt-6">
        <StatusScreen title="链接无效" message="链接不存在或已失效，请向发起人确认。" />
      </main>
    );
  }
  if (poll.status === 'DELETED') {
    return (
      <main className="pt-6">
        <StatusScreen title="该投票已被删除" message="该投票已被发起人删除，数据不再可访问。" />
      </main>
    );
  }

  const submittedId = await readSubmittedSubmissionId(slug);
  const hasSubmitted = await hasValidSubmission(poll.id, submittedId);

  if (!hasSubmitted) {
    return (
      <main className="pt-6">
        <StatusScreen
          title="未找到提交记录"
          message="可能是在其他设备提交，或链接已被清理。你仍可以回到填写页查看状态。"
        >
          <Link href={`/v/${slug}`} className="btn-secondary w-full">
            回到填写页
          </Link>
          <Link href="/" className="btn-secondary w-full">
            返回首页
          </Link>
        </StatusScreen>
      </main>
    );
  }

  const canViewResults =
    poll.resultsVisibility === 'ALWAYS' || poll.resultsVisibility === 'AFTER_SUBMIT';

  return (
    <main className="flex flex-1 flex-col pt-6">
      <div className="card p-6 text-center">
        <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-emerald-50 text-2xl text-emerald-600">
          ✓
        </div>
        <h1 className="mt-4 text-xl font-bold">提交成功</h1>
        <p className="mt-2 text-sm text-ink-500">
          「{poll.title}」的作答已记录，感谢参与。
        </p>

        <div className="mt-6 flex flex-col gap-2">
          {canViewResults ? (
            <Link href={`/v/${slug}/results`} className="btn-primary w-full">
              查看结果
            </Link>
          ) : (
            <p className="rounded-xl bg-slate-50 px-3 py-3 text-sm text-ink-500">
              结果将由发起人查看，感谢你的参与。
            </p>
          )}
          <Link href="/" className="btn-secondary w-full">
            返回首页
          </Link>
        </div>
      </div>

      <p className="mt-4 text-center text-xs text-ink-300">
        同一设备默认限投一次；如为误触重复提交，将以首次提交为准。
      </p>
    </main>
  );
}
