'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { LocalTime } from '@/components/ui/local-time';
import { StatusScreen } from '@/components/ui/status-screen';
import { ResultList } from '@/components/results/result-list';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import { copyText } from '@/lib/clipboard';
import { RESULT_VISIBILITY_LABELS } from '@/lib/constants';
import { clearManageToken, readManageToken } from '@/lib/manage-token';
import type { ManageResponse } from '@/lib/types';

type State =
  | { status: 'loading' }
  | { status: 'forbidden'; message: string }
  | { status: 'gone'; message: string }
  | { status: 'error'; message: string }
  | { status: 'ok'; data: ManageResponse; token: string };

export function ManageView({ id }: { id: string }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [busy, setBusy] = useState<null | 'close' | 'delete'>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const token = readManageToken(id);
    if (!token) {
      setState({ status: 'forbidden', message: '管理链接无效或已过期，请使用创建时保存的链接。' });
      return;
    }
    let cancelled = false;
    apiFetch<ManageResponse>(`/api/manage/${id}`, { token })
      .then((data) => {
        if (!cancelled) setState({ status: 'ok', data, token });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        if (error instanceof ApiClientError) {
          if (error.status === 401) setState({ status: 'forbidden', message: error.message });
          else if (error.status === 410) setState({ status: 'gone', message: error.message });
          else setState({ status: 'error', message: error.message });
        } else {
          setState({ status: 'error', message: '加载失败，请检查网络后重试' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  async function handleClose() {
    if (state.status !== 'ok') return;
    if (!window.confirm('确定要提前截止吗？截止后不可撤回，参与者将无法继续提交。')) return;
    setBusy('close');
    setActionError(null);
    try {
      const response = await apiFetch<{ poll: { status: string; closedAt: string | null } }>(
        `/api/manage/${id}`,
        { method: 'PATCH', body: { action: 'close' }, token: state.token },
      );
      setState({
        status: 'ok',
        token: state.token,
        data: {
          ...state.data,
          poll: {
            ...state.data.poll,
            status: 'closed',
            closedAt: response.poll.closedAt,
          },
        },
      });
    } catch (error) {
      setActionError(error instanceof ApiClientError ? error.message : '操作失败，请稍后重试');
    } finally {
      setBusy(null);
    }
  }

  async function handleDelete() {
    if (state.status !== 'ok') return;
    if (
      !window.confirm(
        '确定要删除该投票吗？删除后分享链接立即失效，数据 30 天后物理清除，不可恢复。',
      )
    ) {
      return;
    }
    setBusy('delete');
    setActionError(null);
    try {
      await apiFetch<void>(`/api/manage/${id}`, { method: 'DELETE', token: state.token });
      clearManageToken(id);
      setState({ status: 'gone', message: '该投票已被删除，分享链接已失效。' });
    } catch (error) {
      setActionError(error instanceof ApiClientError ? error.message : '操作失败，请稍后重试');
    } finally {
      setBusy(null);
    }
  }

  async function handleCopyShare() {
    if (state.status !== 'ok') return;
    const ok = await copyText(state.data.poll.shareUrl);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
  }

  if (state.status === 'loading') {
    return <p className="mt-8 text-center text-sm text-ink-500">加载中…</p>;
  }

  if (state.status === 'forbidden') {
    return (
      <StatusScreen title="无管理权限" message={state.message}>
        <Link href="/" className="btn-secondary w-full">
          返回首页
        </Link>
      </StatusScreen>
    );
  }

  if (state.status === 'gone') {
    return (
      <StatusScreen title="该投票已被删除" message={state.message}>
        <Link href="/" className="btn-secondary w-full">
          返回首页
        </Link>
      </StatusScreen>
    );
  }

  if (state.status === 'error') {
    return (
      <StatusScreen title="加载失败" message={state.message}>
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
  const closed = poll.status === 'closed';
  const shareHref = `/manage/${id}/share#t=${state.token}`;

  return (
    <div className="space-y-4">
      <section className="card p-4">
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-xl font-bold leading-snug break-words">{poll.title}</h1>
          <span
            className={`shrink-0 rounded-full px-2 py-1 text-xs ${
              closed ? 'bg-amber-100 text-amber-800' : 'bg-emerald-100 text-emerald-700'
            }`}
          >
            {closed ? '已截止' : '进行中'}
          </span>
        </div>
        {poll.description ? (
          <p className="mt-2 whitespace-pre-line text-sm text-ink-700">{poll.description}</p>
        ) : null}
        <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-ink-500">
          <div>
            <dt className="inline">参与人数：</dt>
            <dd className="inline font-medium text-ink-900">{summary.submissions}</dd>
          </div>
          <div>
            <dt className="inline">结果可见性：</dt>
            <dd className="inline">{RESULT_VISIBILITY_LABELS[poll.resultsVisibility]}</dd>
          </div>
          <div>
            <dt className="inline">截止时间：</dt>
            <dd className="inline">
              {poll.closesAt ? <LocalTime iso={poll.closesAt} /> : '手动截止'}
            </dd>
          </div>
          <div>
            <dt className="inline">重复提交：</dt>
            <dd className="inline">{poll.allowMultipleSubmissions ? '允许' : '同设备仅 1 次'}</dd>
          </div>
          {poll.closedAt ? (
            <div className="col-span-2">
              <dt className="inline">实际截止：</dt>
              <dd className="inline">
                <LocalTime iso={poll.closedAt} />
              </dd>
            </div>
          ) : null}
        </dl>
      </section>

      <div className="flex gap-2">
        <Link href={shareHref} className="btn-secondary flex-1">
          分享与管理链接
        </Link>
        <button type="button" className="btn-secondary flex-1" onClick={handleCopyShare}>
          {copied ? '已复制' : '复制分享链接'}
        </button>
      </div>

      <section className="card p-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">结果统计</h2>
          <span className="text-xs text-ink-500">{summary.submissions} 人参与</span>
        </div>
        <div className="mt-3">
          <ResultList questions={questions} emptyHint="分享链接邀请大家来投" />
        </div>
        <p className="mt-4 text-xs text-ink-300">
          多选题占比 = 选择该选项人数 / 该题作答人数，合计可能超过 100%
        </p>
      </section>

      {actionError ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {actionError}
        </p>
      ) : null}

      <section className="card p-4">
        <h2 className="text-sm font-semibold text-ink-700">危险操作</h2>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            className="btn-secondary flex-1"
            onClick={handleClose}
            disabled={closed || busy !== null}
          >
            {closed ? '已截止' : busy === 'close' ? '处理中…' : '提前截止'}
          </button>
          <button
            type="button"
            className="btn-danger flex-1"
            onClick={handleDelete}
            disabled={busy !== null}
          >
            {busy === 'delete' ? '删除中…' : '删除投票'}
          </button>
        </div>
        <p className="mt-2 text-xs text-ink-300">
          提前截止不可撤回；删除后分享链接立即失效，数据 30 天后物理清除。
        </p>
      </section>
    </div>
  );
}
