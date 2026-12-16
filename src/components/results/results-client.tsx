'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { LocalTime } from '@/components/ui/local-time';
import { StatusScreen } from '@/components/ui/status-screen';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import type { ResultsResponse } from '@/lib/types';
import { ResultList } from './result-list';

type LoadState =
  | { status: 'loading' }
  | { status: 'ok'; data: ResultsResponse }
  | { status: 'forbidden'; message: string }
  | { status: 'missing'; deleted: boolean; message: string }
  | { status: 'error'; message: string };

export function ResultsClient({ slug }: { slug: string }) {
  const [state, setState] = useState<LoadState>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    apiFetch<ResultsResponse>(`/api/polls/${slug}/results`)
      .then((data) => {
        if (!cancelled) setState({ status: 'ok', data });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (error instanceof ApiClientError) {
          if (error.code === 'RESULTS_FORBIDDEN') {
            setState({ status: 'forbidden', message: error.message });
          } else if (error.code === 'POLL_DELETED') {
            setState({ status: 'missing', deleted: true, message: error.message });
          } else if (error.code === 'POLL_NOT_FOUND') {
            setState({ status: 'missing', deleted: false, message: error.message });
          } else {
            setState({ status: 'error', message: error.message });
          }
        } else {
          setState({ status: 'error', message: '结果加载失败，请检查网络后重试' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [slug]);

  if (state.status === 'loading') {
    return <p className="mt-8 text-center text-sm text-ink-500">结果加载中…</p>;
  }

  if (state.status === 'forbidden') {
    return (
      <StatusScreen title="结果暂不可见" message={state.message}>
        <Link href={`/v/${slug}`} className="btn-primary w-full">
          去填写
        </Link>
        <Link href="/" className="btn-secondary w-full">
          返回首页
        </Link>
      </StatusScreen>
    );
  }

  if (state.status === 'missing') {
    return (
      <StatusScreen
        title={state.deleted ? '该投票已被删除' : '链接无效'}
        message={state.message}
      />
    );
  }

  if (state.status === 'error') {
    return (
      <StatusScreen title="结果加载失败" message={state.message}>
        <button type="button" className="btn-secondary w-full" onClick={() => location.reload()}>
          重新加载
        </button>
        <Link href="/" className="btn-secondary w-full">
          返回首页
        </Link>
      </StatusScreen>
    );
  }

  const { poll, summary, questions } = state.data;

  return (
    <div className="space-y-4">
      <header className="card p-4">
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-xl font-bold leading-snug break-words">{poll.title}</h1>
          <span
            className={`shrink-0 rounded-full px-2 py-1 text-xs ${
              poll.status === 'closed'
                ? 'bg-amber-100 text-amber-800'
                : 'bg-emerald-100 text-emerald-700'
            }`}
          >
            {poll.status === 'closed' ? '已截止' : '进行中'}
          </span>
        </div>
        <p className="mt-2 text-sm text-ink-500">
          {summary.submissions} 人参与
          {poll.closesAt ? (
            <>
              {' · '}截止 <LocalTime iso={poll.closesAt} />
            </>
          ) : (
            ' · 手动截止'
          )}
        </p>
        {summary.lastSubmissionAt ? (
          <p className="mt-1 text-xs text-ink-300">
            最后提交 <LocalTime iso={summary.lastSubmissionAt} />
          </p>
        ) : null}
      </header>

      <div className="card p-4">
        {summary.submissions === 0 ? (
          <div className="py-6 text-center">
            <p className="text-sm text-ink-500">还没有人提交，先分享链接邀请大家来投吧。</p>
          </div>
        ) : null}
        <ResultList questions={questions} emptyHint="分享链接邀请大家来投" />
      </div>

      <p className="text-center text-xs text-ink-300">
        多选题占比 = 选择该选项人数 / 该题作答人数，合计可能超过 100%
      </p>
    </div>
  );
}
