import type { Metadata } from 'next';
import Link from 'next/link';
import { FillForm } from '@/components/fill/fill-form';
import { LocalTime } from '@/components/ui/local-time';
import { StatusScreen } from '@/components/ui/status-screen';
import { APP_NAME } from '@/lib/constants';
import type { PublicPoll } from '@/lib/types';
import { recordEvent } from '@/server/services/event-service';
import { findPollBySlug, toPublicPoll } from '@/server/services/poll-service';
import { hasValidSubmission } from '@/server/services/submission-service';
import { isValidSlug } from '@/server/validation/schemas';
import { readSubmittedSubmissionId } from '@/server/viewer';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  if (!isValidSlug(slug)) return { title: '链接无效' };
  try {
    const poll = await findPollBySlug(slug);
    if (!poll || poll.status === 'DELETED') return { title: '链接无效' };
    const description =
      poll.description ?? `${poll.questions.length} 道题，1 分钟投完，无需登录。`;
    return {
      title: poll.title,
      description,
      openGraph: {
        title: poll.title,
        description,
        type: 'website',
      },
      robots: { index: false, follow: false },
    };
  } catch {
    return { title: '链接无效' };
  }
}

function PollHeader({ poll }: { poll: PublicPoll }) {
  return (
    <header className="card p-4">
      <h1 className="text-xl font-bold leading-snug break-words">{poll.title}</h1>
      {poll.description ? (
        <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-ink-700">
          {poll.description}
        </p>
      ) : null}
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-ink-500">
        {poll.isAnonymous ? (
          <span className="rounded-full bg-slate-100 px-2 py-1">🔒 匿名</span>
        ) : null}
        <span className="rounded-full bg-slate-100 px-2 py-1">
          {poll.questions.length} 题
        </span>
        {poll.closesAt ? (
          <span className="rounded-full bg-slate-100 px-2 py-1">
            截止 <LocalTime iso={poll.closesAt} />
          </span>
        ) : (
          <span className="rounded-full bg-slate-100 px-2 py-1">手动截止</span>
        )}
        {poll.status === 'closed' ? (
          <span className="rounded-full bg-amber-100 px-2 py-1 text-amber-800">已截止</span>
        ) : null}
      </div>
    </header>
  );
}

export default async function FillPage({ params }: PageProps) {
  const { slug } = await params;

  if (!isValidSlug(slug)) {
    return (
      <main className="pt-6">
        <StatusScreen
          title="链接无效"
          message="链接不存在或已失效，请向发起人确认后再试。"
        />
      </main>
    );
  }

  const poll = await findPollBySlug(slug);

  if (!poll) {
    return (
      <main className="pt-6">
        <StatusScreen title="链接无效" message="链接不存在或已失效，请向发起人确认后再试。" />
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

  const view = toPublicPoll(poll);
  const submittedId = await readSubmittedSubmissionId(slug);
  const hasSubmitted = await hasValidSubmission(poll.id, submittedId);
  const canViewResults =
    view.resultsVisibility === 'ALWAYS' ||
    (view.resultsVisibility === 'AFTER_SUBMIT' && hasSubmitted);

  await recordEvent('poll_viewed', poll.id, { status: view.status, source: 'share' });

  const resultsLink = (
    <Link href={`/v/${slug}/results`} className="btn-primary w-full">
      查看结果
    </Link>
  );

  return (
    <main className="flex flex-1 flex-col">
      <div className="flex items-center justify-between py-4">
        <Link href="/" className="text-sm text-ink-500">
          {APP_NAME}
        </Link>
        <span className="text-xs text-ink-300">免登录参与</span>
      </div>

      <PollHeader poll={view} />

      {view.status === 'closed' ? (
        <div className="mt-4">
          <StatusScreen
            title="该投票已截止"
            message="已到截止时间，提交已停止，已提交的数据会被完整保留。"
            detail={
              view.closedAt || view.closesAt ? (
                <p>
                  截止时间 <LocalTime iso={(view.closedAt ?? view.closesAt)!} />
                </p>
              ) : null
            }
          >
            {canViewResults ? resultsLink : null}
            <Link href="/" className="btn-secondary w-full">
              返回首页
            </Link>
          </StatusScreen>
        </div>
      ) : hasSubmitted ? (
        <div className="card mt-4 p-6 text-center">
          <h2 className="text-lg font-semibold">你已提交过该投票</h2>
          <p className="mt-2 text-sm leading-relaxed text-ink-500">
            同一设备默认只能提交一次，感谢参与。
          </p>
          <div className="mt-6 flex flex-col gap-2">
            {canViewResults ? (
              resultsLink
            ) : (
              <p className="hint">结果将由发起人查看。</p>
            )}
            <Link href="/" className="btn-secondary w-full">
              返回首页
            </Link>
          </div>
        </div>
      ) : (
        <div className="mt-4">
          <FillForm poll={view} canViewResults={canViewResults} />
        </div>
      )}

      <footer className="mt-auto pt-6 text-center text-xs text-ink-300">
        <Link href="/privacy" className="underline underline-offset-4">
          隐私与能力边界
        </Link>
      </footer>
    </main>
  );
}
