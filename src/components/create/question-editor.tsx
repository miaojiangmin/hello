'use client';

import { useFieldArray, type Control, type FieldErrors, type UseFormRegister } from 'react-hook-form';
import { OPTIONS_MAX, OPTIONS_MIN } from '@/lib/constants';
import type { CreateFormValues } from './types';

interface QuestionEditorProps {
  index: number;
  control: Control<CreateFormValues>;
  register: UseFormRegister<CreateFormValues>;
  errors: FieldErrors<CreateFormValues>;
  canRemove: boolean;
  onRemove: () => void;
}

/** 单题编辑器：题目、题型、选项增删、必答开关（产品 4.3-①） */
export function QuestionEditor({
  index,
  control,
  register,
  errors,
  canRemove,
  onRemove,
}: QuestionEditorProps) {
  const { fields, append, remove } = useFieldArray({
    control,
    name: `questions.${index}.options`,
  });

  const questionError = errors.questions?.[index];
  const optionsError = questionError?.options;
  const listError =
    optionsError && !Array.isArray(optionsError) ? optionsError.message : undefined;

  return (
    <section className="card p-4" aria-labelledby={`question-${index}-heading`}>
      <div className="flex items-center justify-between">
        <h2 id={`question-${index}-heading`} className="text-sm font-semibold text-ink-700">
          第 {index + 1} 题
        </h2>
        {canRemove ? (
          <button
            type="button"
            onClick={onRemove}
            className="min-h-11 rounded-lg px-2 text-sm text-ink-500 hover:text-red-600"
          >
            删除
          </button>
        ) : null}
      </div>

      <div className="mt-2">
        <label htmlFor={`question-${index}-title`} className="field-label">
          题目
        </label>
        <input
          id={`question-${index}-title`}
          className="field-input"
          placeholder="例如：周五团建去哪吃？"
          maxLength={200}
          aria-invalid={Boolean(questionError?.title)}
          {...register(`questions.${index}.title`)}
        />
        {questionError?.title?.message ? (
          <p className="mt-1 text-sm text-red-600" role="alert">
            {questionError.title.message}
          </p>
        ) : null}
      </div>

      <fieldset className="mt-3">
        <legend className="field-label">题型</legend>
        <div className="flex gap-2">
          <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-2 rounded-xl border border-line px-3 text-sm has-checked:border-brand-500 has-checked:bg-brand-50">
            <input type="radio" value="single" {...register(`questions.${index}.type`)} />
            单选
          </label>
          <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-2 rounded-xl border border-line px-3 text-sm has-checked:border-brand-500 has-checked:bg-brand-50">
            <input type="radio" value="multiple" {...register(`questions.${index}.type`)} />
            多选
          </label>
        </div>
      </fieldset>

      <div className="mt-3">
        <p className="field-label">选项（{OPTIONS_MIN}–{OPTIONS_MAX} 个）</p>
        <ul className="space-y-2">
          {fields.map((field, optionIndex) => {
            const optionError = Array.isArray(optionsError)
              ? optionsError[optionIndex]
              : undefined;
            return (
              <li key={field.id} className="flex items-start gap-2">
                <span className="mt-2.5 w-4 shrink-0 text-sm text-ink-300">{optionIndex + 1}</span>
                <div className="flex-1">
                  <label htmlFor={`question-${index}-option-${optionIndex}`} className="sr-only">
                    第 {index + 1} 题的第 {optionIndex + 1} 个选项
                  </label>
                  <input
                    id={`question-${index}-option-${optionIndex}`}
                    className="field-input"
                    placeholder={`选项 ${optionIndex + 1}`}
                    maxLength={80}
                    aria-invalid={Boolean(optionError)}
                    {...register(`questions.${index}.options.${optionIndex}.label`)}
                  />
                  {optionError?.label?.message ? (
                    <p className="mt-1 text-sm text-red-600" role="alert">
                      {optionError.label.message}
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => remove(optionIndex)}
                  disabled={fields.length <= OPTIONS_MIN}
                  aria-label={`删除第 ${optionIndex + 1} 个选项`}
                  className="mt-1 flex size-11 items-center justify-center rounded-lg text-ink-300 hover:text-red-600 disabled:opacity-40"
                >
                  ✕
                </button>
              </li>
            );
          })}
        </ul>
        {listError ? (
          <p className="mt-1 text-sm text-red-600" role="alert">
            {listError}
          </p>
        ) : null}
        <button
          type="button"
          onClick={() => append({ label: '' })}
          disabled={fields.length >= OPTIONS_MAX}
          className="mt-2 min-h-11 text-sm font-medium text-brand-600 disabled:opacity-40"
        >
          + 添加选项
        </button>
      </div>

      <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-2 text-sm text-ink-700">
        <input type="checkbox" className="size-4 accent-brand-600" {...register(`questions.${index}.required`)} />
        必答（关闭后整题可跳过）
      </label>
    </section>
  );
}
