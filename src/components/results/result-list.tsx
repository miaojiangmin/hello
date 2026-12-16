import type { ResultQuestion } from '@/lib/types';

interface ResultListProps {
  questions: ResultQuestion[];
  /** 组织者视角：空结果时展示分享入口 */
  emptyHint?: string;
}

/** 结果列表：条形图用 CSS 宽度，不引入图表库（架构 8.2） */
export function ResultList({ questions, emptyHint }: ResultListProps) {
  if (questions.length === 0) {
    return <p className="text-sm text-ink-500">暂无题目数据</p>;
  }

  return (
    <div className="space-y-5">
      {questions.map((question, index) => {
        const empty = question.answered === 0;
        return (
          <section key={question.id} aria-labelledby={`result-q-${index}`}>
            <div className="flex items-start justify-between gap-2">
              <h2 id={`result-q-${index}`} className="text-[15px] font-semibold leading-snug">
                {index + 1}. {question.title}
              </h2>
              <span className="mt-0.5 shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-ink-500">
                {question.type === 'SINGLE' ? '单选' : '多选'}
              </span>
            </div>

            <p className="mt-1 text-xs text-ink-500">
              {question.answered} 人参与
              {question.type === 'MULTIPLE' ? `，共 ${question.totalSelections} 次选择` : ''}
            </p>

            {empty ? (
              <p className="mt-3 rounded-xl bg-slate-50 px-3 py-3 text-sm text-ink-500">
                暂无作答{emptyHint ? `，${emptyHint}` : ''}
              </p>
            ) : (
              <ul className="mt-2 space-y-2.5">
                {question.options.map((option) => {
                  const percent = Math.round(option.share * 100);
                  return (
                    <li key={option.id}>
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="min-w-0 break-words">{option.label}</span>
                        <span className="shrink-0 tabular-nums text-ink-500">
                          {option.votes} 票 · {percent}%
                        </span>
                      </div>
                      <div
                        className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100"
                        role="img"
                        aria-label={`${option.label}：${option.votes} 票，占比 ${percent}%`}
                      >
                        <div
                          className="h-full rounded-full bg-brand-500"
                          style={{ width: `${percent}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
