'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  STATUS_COPY,
  idempotencyStorageKey,
  type QuestionTypeValue,
} from '@/lib/constants';
import { apiFetch, ApiClientError } from '@/lib/api-client';
import { deviceHeaders, newUuid } from '@/lib/device';
import type { PublicPoll, SubmitResponse } from '@/lib/types';
import { LocalTime } from '@/components/ui/local-time';

interface FillFormProps {
  poll: PublicPoll;
  canViewResults: boolean;
}

type BlockedState = 'closed' | 'deleted' | 'already' | null;

function getIdempotencyKey(slug: string): string {
  const storageKey = idempotencyStorageKey(slug);
  try {
    const existing = window.sessionStorage.getItem(storageKey);
    if (existing) return existing;
    const created = newUuid();
    window.sessionStorage.setItem(storageKey, created);
    return created;
  } catch {
    return newUuid();
  }
}

function clearIdempotencyKey(slug: string): void {
  try {
    window.sessionStorage.removeItem(idempotencyStorageKey(slug));
  } catch {
    // 忽略
  }
}

export function FillForm({ poll, canViewResults }: FillFormProps) {
  const router = useRouter();
  const [selected, setSelected] = useState<Record<string, string[]>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [blocked, setBlocked] = useState<BlockedState>(null);

  const resultsHref = `/v/${poll.slug}/results`;
  const showResultsLink = canViewResults || poll.resultsVisibility === 'ALWAYS';

  const totalSeconds = useMemo(() => Math.max(20, poll.questions.length * 10), [poll.questions.length]);

  function toggle(questionId: string, optionId: string, type: QuestionTypeValue) {
    setSelected((previous) => {
      const current = previous[questionId] ?? [];
      if (type === 'SINGLE') return { ...previous, [questionId]: [optionId] };
      const next = current.includes(optionId)
        ? current.filter((id) => id !== optionId)
        : [...current, optionId];
      return { ...previous, [questionId]: next };
    });
    setErrors((previous) => {
      if (!previous[questionId]) return previous;
      const next = { ...previous };
      delete next[questionId];
      return next;
    });
  }

  function validate(): boolean {
    const nextErrors: Record<string, string> = {};
    poll.questions.forEach((question, index) => {
      const chosen = selected[question.id] ?? [];
      if (question.required && chosen.length === 0) {
        nextErrors[question.id] = `第 ${index + 1} 题为必答题，请选择后提交`;
      }
      if (question.type === 'SINGLE' && chosen.length > 1) {
        nextErrors[question.id] = '单选题只能选择 1 项';
      }
    });
    setErrors(nextErrors);
    const firstId = poll.questions.find((question) => nextErrors[question.id])?.id;
    if (firstId) {
      const element = document.getElementById(`fill-question-${firstId}`);
      element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return false;
    }
    return true;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);
    if (!validate()) return;

    const answers = poll.questions
      .map((question) => ({
        questionId: question.id,
        optionIds: selected[question.id] ?? [],
      }))
      .filter((answer) => answer.optionIds.length > 0);

    setSubmitting(true);
    try {
      await apiFetch<SubmitResponse>(`/api/polls/${poll.slug}/submissions`, {
        method: 'POST',
        headers: deviceHeaders(),
        body: { idempotencyKey: getIdempotencyKey(poll.slug), answers },
      });
      clearIdempotencyKey(poll.slug);
      router.replace(`/v/${poll.slug}/done`);
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.code === 'ALREADY_SUBMITTED') {
          clearIdempotencyKey(poll.slug);
          setBlocked('already');
        } else if (error.code === 'POLL_CLOSED') {
          setBlocked('closed');
        } else if (error.code === 'POLL_DELETED') {
          setBlocked('deleted');
        } else if (error.code === 'VALIDATION_FAILED' && error.fields.length > 0) {
          const nextErrors: Record<string, string> = {};
          for (const field of error.fields) {
            if (field.questionId) nextErrors[field.questionId] = field.message ?? '请检查该题';
          }
          setErrors(nextErrors);
          const firstId = error.fields.find((field) => field.questionId)?.questionId;
          if (firstId) {
            document
              .getElementById(`fill-question-${firstId}`)
              ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }
        } else {
          setFormError(error.message);
        }
      } else {
        setFormError(STATUS_COPY.network);
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (blocked === 'already') {
    return (
      <StateBlock
        title="你已提交过该投票"
        message="感谢参与。同一设备默认只能提交一次，如需修改请联系发起人。"
      >
        {showResultsLink ? (
          <Link href={resultsHref} className="btn-primary w-full">
            查看结果
          </Link>
        ) : (
          <p className="hint">结果将由发起人查看。</p>
        )}
        <Link href="/" className="btn-secondary w-full">
          返回首页
        </Link>
      </StateBlock>
    );
  }

  if (blocked === 'closed') {
    return (
      <StateBlock
        title="该投票已截止"
        message={`${STATUS_COPY.closed}${poll.closesAt ? `（截止时间 ${poll.closesAt}）` : ''}`}
      >
        {showResultsLink ? (
          <Link href={resultsHref} className="btn-primary w-full">
            查看结果
          </Link>
        ) : null}
        <Link href="/" className="btn-secondary w-full">
          返回首页
        </Link>
      </StateBlock>
    );
  }

  if (blocked === 'deleted') {
    return (
      <StateBlock title="该投票已被删除" message={STATUS_COPY.deleted}>
        <Link href="/" className="btn-secondary w-full">
          返回首页
        </Link>
      </StateBlock>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-1 flex-col">
      <div className="space-y-4">
        {poll.questions.map((question, index) => {
          const chosen = selected[question.id] ?? [];
          const error = errors[question.id];
          return (
            <fieldset
              key={question.id}
              id={`fill-question-${question.id}`}
              className="card p-4"
              aria-describedby={error ? `fill-error-${question.id}` : undefined}
            >
              <legend className="px-1 text-[15px] font-semibold leading-snug">
                {index + 1}. {question.title}
                {question.required ? <span className="ml-1 text-red-600">*</span> : null}
                {question.type === 'MULTIPLE' ? (
                  <span className="ml-1 font-normal text-ink-500">（可多选）</span>
                ) : null}
              </legend>
              <div className="mt-2 space-y-1.5">
                {question.options.map((option) => {
                  const checked = chosen.includes(option.id);
                  return (
                    <label
                      key={option.id}
                      className={`flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-[15px] transition-colors ${
                        checked
                          ? 'border-brand-500 bg-brand-50'
                          : 'border-line bg-white hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type={question.type === 'SINGLE' ? 'radio' : 'checkbox'}
                        name={`question-${question.id}`}
                        value={option.id}
                        checked={checked}
                        onChange={() => toggle(question.id, option.id, question.type)}
                        className="size-4 shrink-0 accent-brand-600"
                      />
                      <span className="break-words">{option.label}</span>
                    </label>
                  );
                })}
              </div>
              {question.type === 'MULTIPLE' ? (
                <p className="mt-2 text-xs text-ink-500">已选 {chosen.length} 项</p>
              ) : null}
              {error ? (
                <p id={`fill-error-${question.id}`} className="mt-2 text-sm text-red-600" role="alert">
                  {error}
                </p>
              ) : null}
            </fieldset>
          );
        })}
      </div>

      {formError ? (
        <p
          className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700"
          role="alert"
          aria-live="polite"
        >
          {formError}
        </p>
      ) : null}

      <div className="sticky bottom-0 mt-4 bg-slate-50 pb-4 pt-3 shadow-[0_-10px_18px_-16px_rgba(15,23,42,0.25)]">
        <button type="submit" className="btn-primary w-full" disabled={submitting}>
          {submitting ? '提交中…' : '提交投票'}
        </button>
        <p className="mt-2 text-center text-xs text-ink-500">
          共 {poll.questions.length} 题，约 {totalSeconds} 秒
          {poll.closesAt ? (
            <>
              {' · '}截止 <LocalTime iso={poll.closesAt} />
            </>
          ) : null}
        </p>
      </div>
    </form>
  );
}

function StateBlock({
  title,
  message,
  children,
}: {
  title: string;
  message: string;
  children: ReactNode;
}) {
  return (
    <div className="card mt-4 p-6 text-center">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="mt-2 text-sm leading-relaxed text-ink-500">{message}</p>
      <div className="mt-6 flex flex-col gap-2">{children}</div>
    </div>
  );
}
