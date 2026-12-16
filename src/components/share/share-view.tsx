'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import { copyText } from '@/lib/clipboard';
import { readManageToken } from '@/lib/manage-token';
import type { ManageResponse } from '@/lib/types';
import { StatusScreen } from '@/components/ui/status-screen';
import { LocalTime } from '@/components/ui/local-time';

type State =
  | { status: 'loading' }
  | { status: 'forbidden'; message: string }
  | { status: 'gone'; message: string }
  | { status: 'error'; message: string }
  | { status: 'ok'; data: ManageResponse; token: string };

function shareMessage(title: string, url: string): string {
  return `我在收集「${title}」，1 分钟投一下：${url}`;
}

export function ShareView({ id }: { id: string }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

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
          if (error.status === 401) {
            setState({ status: 'forbidden', message: error.message });
          } else if (error.status === 410) {
            setState({ status: 'gone', message: error.message });
          } else {
            setState({ status: 'error', message: error.message });
          }
        } else {
          setState({ status: 'error', message: '加载失败，请检查网络后重试' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const shareUrl = state.status === 'ok' ? state.data.poll.shareUrl : '';

  // 二维码按需动态加载 qrcode，避免进入填写页首屏包（架构 8.2）
  useEffect(() => {
    if (!shareUrl) return;
    let cancelled = false;
    import('qrcode')
      .then((QRCode) => QRCode.toDataURL(shareUrl, { width: 360, margin: 1 }))
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [shareUrl]);

  const handleCopy = useCallback(async (key: string, text: string) => {
    const ok = await copyText(text);
    if (ok) {
      setCopied(key);
      window.setTimeout(() => setCopied((current) => (current === key ? null : current)), 2000);
    }
  }, []);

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

  const { poll } = state.data;
  const message = shareMessage(poll.title, poll.shareUrl);
  const manageHref = `/manage/${id}#t=${state.token}`;

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
        发布成功！把下面的链接或二维码发到群里即可开始收集。
      </div>

      <section className="card p-4">
        <h2 className="text-base font-semibold">{poll.title}</h2>
        <p className="mt-1 text-xs text-ink-500">
          {poll.status === 'closed' ? '已截止' : '进行中'}
          {poll.closesAt ? (
            <>
              {' · '}截止 <LocalTime iso={poll.closesAt} />
            </>
          ) : (
            ' · 手动截止'
          )}
          {poll.isAnonymous ? ' · 匿名' : ''}
        </p>
      </section>

      <section className="card p-4">
        <label htmlFor="share-url" className="field-label">
          分享链接
        </label>
        <div className="flex gap-2">
          <input id="share-url" readOnly value={poll.shareUrl} className="field-input" />
        </div>
        <div className="mt-2 flex gap-2">
          <button
            type="button"
            className="btn-secondary flex-1"
            onClick={() => handleCopy('url', poll.shareUrl)}
          >
            {copied === 'url' ? '已复制' : '复制链接'}
          </button>
          <a
            href={poll.shareUrl}
            target="_blank"
            rel="noreferrer"
            className="btn-secondary flex-1"
          >
            打开填写页
          </a>
        </div>

        <div className="mt-5 flex flex-col items-center">
          {qrDataUrl ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrDataUrl}
                alt={`分享二维码：${poll.shareUrl}`}
                width={180}
                height={180}
                className="rounded-xl border border-line"
              />
              <a href={qrDataUrl} download={`vote-${poll.slug}.png`} className="mt-2 text-sm text-brand-600">
                保存二维码
              </a>
            </>
          ) : (
            <p className="hint">二维码生成中…</p>
          )}
        </div>

        <div className="mt-5">
          <p className="field-label">分享文案</p>
          <p className="rounded-xl bg-slate-50 px-3 py-2 text-sm leading-relaxed break-words">
            {message}
          </p>
          <button
            type="button"
            className="btn-secondary mt-2 w-full"
            onClick={() => handleCopy('message', message)}
          >
            {copied === 'message' ? '已复制' : '复制分享文案'}
          </button>
        </div>
      </section>

      <section className="card border-amber-200 bg-amber-50 p-4">
        <h2 className="text-sm font-semibold text-amber-900">管理链接（唯一凭证，请务必保存）</h2>
        <p className="mt-1 text-xs leading-relaxed text-amber-800">
          这是你之后查看结果、提前截止、删除该投票的唯一凭证。换设备或清理浏览器后需要重新粘贴。
          我们不会通过短信或邮件发送，丢失后无法找回。
        </p>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            className="btn-secondary flex-1"
            onClick={() => handleCopy('manage', poll.manageUrl)}
          >
            {copied === 'manage' ? '已复制' : '复制管理链接'}
          </button>
          <Link href={manageHref} className="btn-secondary flex-1">
            进入管理页
          </Link>
        </div>
      </section>

      <Link href={manageHref} className="btn-primary w-full">
        查看结果
      </Link>
    </div>
  );
}
