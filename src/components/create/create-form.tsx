'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useFieldArray, useForm, type FieldPath } from 'react-hook-form';
import {
  DRAFT_STORAGE_KEY,
  QUESTIONS_MAX,
  RESULT_VISIBILITY_LABELS,
  RESULT_VISIBILITY_VALUES,
  manageStorageKey,
} from '@/lib/constants';
import { apiFetch, ApiClientError, sendEvent } from '@/lib/api-client';
import { localInputToIso } from '@/lib/time';
import type { CreatePollResponse } from '@/lib/types';
import { validateCreatePoll } from '@/server/validation/schemas';
import { QuestionEditor } from './question-editor';
import { defaultCreateValues, emptyQuestion, type CreateFormValues } from './types';

function toPayload(values: CreateFormValues) {
  return {
    title: values.title,
    description: values.description,
    isAnonymous: values.isAnonymous,
    allowMultipleSubmissions: values.allowMultipleSubmissions,
    resultsVisibility: values.resultsVisibility,
    closesAt: values.closesAt ? localInputToIso(values.closesAt) : null,
    questions: values.questions.map((question) => ({
      title: question.title,
      type: question.type,
      required: question.required,
      options: question.options.map((option) => option.label),
    })),
  };
}

function elementIdForPath(path: (string | number)[]): string | null {
  if (path.length === 1) {
    if (path[0] === 'title') return 'poll-title';
    if (path[0] === 'description') return 'poll-description';
    if (path[0] === 'closesAt') return 'poll-closes-at';
    if (path[0] === 'questions') return 'add-question';
    return null;
  }
  if (path[0] !== 'questions') return null;
  const qIndex = path[1];
  if (typeof qIndex !== 'number') return null;
  if (path.length === 2) return `question-${qIndex}-title`;
  if (path[2] === 'title') return `question-${qIndex}-title`;
  if (path[2] === 'type') return `question-${qIndex}-heading`;
  if (path[2] === 'options') {
    const oIndex = typeof path[3] === 'number' ? path[3] : 0;
    return `question-${qIndex}-option-${oIndex}`;
  }
  return null;
}

export function CreateForm() {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const startedRef = useRef(false);

  const {
    register,
    control,
    handleSubmit,
    watch,
    reset,
    setError,
    clearErrors,
    formState: { errors },
  } = useForm<CreateFormValues>({ defaultValues: defaultCreateValues() });

  const { fields, append, remove } = useFieldArray({ control, name: 'questions' });

  // 进入创建页埋点（create_started）
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    sendEvent('create_started', null, { source: 'create_page' });
  }, []);

  // 草稿：进入时恢复，编辑时暂存（产品 5.8：草稿仅前端）
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) {
        const draft = JSON.parse(raw) as CreateFormValues;
        if (draft && Array.isArray(draft.questions) && draft.questions.length > 0) {
          reset(draft);
        }
      }
    } catch {
      // 忽略损坏的草稿
    }
  }, [reset]);

  useEffect(() => {
    const subscription = watch((values) => {
      try {
        window.sessionStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(values));
      } catch {
        // 存储不可用时静默
      }
    });
    return () => subscription.unsubscribe();
  }, [watch]);

  const values = watch();
  const configuredCount = [
    values.isAnonymous === false,
    Boolean(values.closesAt),
    values.allowMultipleSubmissions === true,
    values.resultsVisibility !== undefined && values.resultsVisibility !== 'AFTER_SUBMIT',
  ].filter(Boolean).length;

  const onSubmit = handleSubmit(async (formValues) => {
    setFormError(null);
    clearErrors();

    const payload = toPayload(formValues);
    const checked = validateCreatePoll(payload);
    if (!checked.ok) {
      const firstPath = checked.issues[0]?.path ?? [];
      for (const issue of checked.issues) {
        const path = issue.path.join('.') as FieldPath<CreateFormValues>;
        setError(path, { type: 'manual', message: issue.message });
      }
      const elementId = elementIdForPath(firstPath);
      if (elementId) {
        const element = document.getElementById(elementId);
        element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
          element.focus({ preventScroll: true });
        }
      }
      return;
    }

    setSubmitting(true);
    try {
      const response = await apiFetch<CreatePollResponse>('/api/polls', {
        method: 'POST',
        body: payload,
      });
      try {
        window.sessionStorage.setItem(
          manageStorageKey(response.poll.id),
          response.manageToken,
        );
        window.sessionStorage.removeItem(DRAFT_STORAGE_KEY);
      } catch {
        // 存储不可用时仍可通过管理链接访问
      }
      router.replace(`/manage/${response.poll.id}/share#t=${response.manageToken}`);
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.fields.length > 0) {
          for (const field of error.fields) {
            setError(field.path as FieldPath<CreateFormValues>, {
              type: 'manual',
              message: field.message ?? '内容有误',
            });
          }
          const elementId = elementIdForPath((error.fields[0]?.path ?? '').split('.'));
          const element = elementId ? document.getElementById(elementId) : null;
          element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else {
          setFormError(error.message);
        }
      } else {
        setFormError('发布失败，请检查网络后重试');
      }
    } finally {
      setSubmitting(false);
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-1 flex-col">
      <header className="flex items-center justify-between py-5">
        <Link href="/" className="min-h-11 content-center text-sm text-ink-500">
          ← 返回
        </Link>
        <h1 className="text-base font-semibold">创建投票</h1>
        <span className="w-12" aria-hidden />
      </header>

      <section className="card p-4">
        <label htmlFor="poll-title" className="field-label">
          标题 <span className="text-red-600">*</span>
        </label>
        <input
          id="poll-title"
          autoFocus
          className="field-input"
          placeholder="例如：周五团建去哪吃？"
          maxLength={100}
          aria-invalid={Boolean(errors.title)}
          {...register('title')}
        />
        {errors.title?.message ? (
          <p className="mt-1 text-sm text-red-600" role="alert">
            {errors.title.message}
          </p>
        ) : null}

        <label htmlFor="poll-description" className="field-label mt-4">
          说明（选填）
        </label>
        <textarea
          id="poll-description"
          className="field-input min-h-20 resize-y"
          placeholder="例如：本周五晚上，人均 100 内"
          maxLength={500}
          {...register('description')}
        />
        {errors.description?.message ? (
          <p className="mt-1 text-sm text-red-600" role="alert">
            {errors.description.message}
          </p>
        ) : null}
      </section>

      <div className="mt-4 space-y-4">
        {fields.map((field, index) => (
          <QuestionEditor
            key={field.id}
            index={index}
            control={control}
            register={register}
            errors={errors}
            canRemove={fields.length > 1}
            onRemove={() => remove(index)}
          />
        ))}
      </div>

      {errors.questions?.message ? (
        <p className="mt-2 text-sm text-red-600" role="alert">
          {errors.questions.message}
        </p>
      ) : null}

      <button
        id="add-question"
        type="button"
        onClick={() => append(emptyQuestion())}
        disabled={fields.length >= QUESTIONS_MAX}
        className="btn-secondary mt-4 w-full disabled:opacity-40"
      >
        + 添加题目（{fields.length}/{QUESTIONS_MAX}）
      </button>

      <details className="card mt-4 p-4">
        <summary className="cursor-pointer text-sm font-medium text-ink-700">
          更多设置
          <span className="ml-2 text-ink-500">
            {configuredCount > 0 ? `已设 ${configuredCount} 项` : '默认匿名、提交后可见'}
          </span>
        </summary>

        <div className="mt-4 space-y-4">
          <label className="flex min-h-11 items-center justify-between gap-3 text-sm">
            <span>
              匿名投票
              <span className="mt-0.5 block text-xs text-ink-500">不收集、不展示参与者身份</span>
            </span>
            <input
              type="checkbox"
              className="size-5 accent-brand-600"
              {...register('isAnonymous')}
            />
          </label>

          <div>
            <label htmlFor="poll-closes-at" className="field-label">
              截止时间（选填，不填为手动截止）
            </label>
            <input
              id="poll-closes-at"
              type="datetime-local"
              className="field-input"
              {...register('closesAt')}
            />
            {errors.closesAt?.message ? (
              <p className="mt-1 text-sm text-red-600" role="alert">
                {errors.closesAt.message}
              </p>
            ) : null}
          </div>

          <label className="flex min-h-11 items-center justify-between gap-3 text-sm">
            <span>
              允许重复提交
              <span className="mt-0.5 block text-xs text-ink-500">
                默认关闭：同一设备仅限投一次
              </span>
            </span>
            <input
              type="checkbox"
              className="size-5 accent-brand-600"
              {...register('allowMultipleSubmissions')}
            />
          </label>

          <div>
            <label htmlFor="poll-visibility" className="field-label">
              结果可见性
            </label>
            <select id="poll-visibility" className="field-input" {...register('resultsVisibility')}>
              {RESULT_VISIBILITY_VALUES.map((value) => (
                <option key={value} value={value}>
                  {RESULT_VISIBILITY_LABELS[value]}
                </option>
              ))}
            </select>
          </div>
        </div>
      </details>

      {formError ? (
        <p className="mt-4 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {formError}
        </p>
      ) : null}

      <div className="sticky bottom-0 mt-6 bg-slate-50 pb-4 pt-3 shadow-[0_-10px_18px_-16px_rgba(15,23,42,0.25)]">
        <button type="submit" className="btn-primary w-full" disabled={submitting}>
          {submitting ? '发布中…' : '发布并获取链接'}
        </button>
        <p className="mt-2 text-center text-xs text-ink-500">
          发布后会生成分享链接、二维码和管理链接，请务必保存管理链接
        </p>
      </div>
    </form>
  );
}
