/**
 * 结果聚合服务：唯一统计口径来源（架构 4.5）。
 * 单选与多选都以"该题作答人数"为分母，多选额外给出 totalSelections。
 */

import { Prisma } from '@prisma/client';
import type { QuestionType } from '@prisma/client';
import type {
  EffectiveStatus,
  ManageResponse,
  ResultQuestion,
  ResultsResponse,
  ResultsTotals,
} from '@/lib/types';
import { prisma } from '../db';
import { apiErrors } from '../http/errors';
import { manageUrlFor, shareUrlFor } from '../config';
import { resolveStatus, type PollWithQuestions } from './poll-service';

interface AggregationRow {
  question_position: number;
  question_id: string;
  type: QuestionType;
  title: string;
  answered_count: number | bigint | null;
  option_position: number;
  option_id: string;
  label: string;
  votes: number | bigint;
  total_selections: number | bigint | null;
}

function toNumber(value: number | bigint | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return typeof value === 'bigint' ? Number(value) : value;
}

/** 聚合 SQL（架构 4.5 的唯一统计口径），参数化绑定 poll_id */
function aggregationSql(pollId: string): Prisma.Sql {
  return Prisma.sql`
  WITH answered AS (
    SELECT q.id AS question_id, COUNT(DISTINCT a.submission_id) AS answered_count
    FROM questions q
    LEFT JOIN answers a ON a.question_id = q.id
    WHERE q.poll_id = ${pollId}::uuid
    GROUP BY q.id
  ), totals AS (
    SELECT a.question_id, COUNT(*) AS total_selections
    FROM answers a
    JOIN questions q2 ON q2.id = a.question_id
    WHERE q2.poll_id = ${pollId}::uuid
    GROUP BY a.question_id
  )
  SELECT q.position AS question_position,
         q.id       AS question_id,
         q.type,
         q.title,
         COALESCE(ans.answered_count, 0)  AS answered_count,
         o.position AS option_position,
         o.id       AS option_id,
         o.label,
         COUNT(a.submission_id)           AS votes,
         COALESCE(tot.total_selections, 0) AS total_selections
  FROM questions q
  JOIN options o              ON o.question_id = q.id
  LEFT JOIN answers a         ON a.option_id = o.id
  LEFT JOIN answered ans      ON ans.question_id = q.id
  LEFT JOIN totals tot        ON tot.question_id = q.id
  WHERE q.poll_id = ${pollId}::uuid
  GROUP BY q.position, q.id, q.type, q.title, ans.answered_count,
           o.position, o.id, o.label, tot.total_selections
  ORDER BY q.position ASC, votes DESC, o.position ASC
`;
}

/** 聚合每题票数与占比 */
export async function aggregateQuestions(pollId: string): Promise<ResultQuestion[]> {
  const rows = await prisma.$queryRaw<AggregationRow[]>(aggregationSql(pollId));

  const questions = new Map<string, ResultQuestion>();
  for (const row of rows) {
    const answered = toNumber(row.answered_count);
    const votes = toNumber(row.votes);
    const totalSelections = toNumber(row.total_selections);
    let question = questions.get(row.question_id);
    if (!question) {
      question = {
        id: row.question_id,
        position: row.question_position,
        title: row.title,
        type: row.type,
        answered,
        totalSelections,
        options: [],
      };
      questions.set(row.question_id, question);
    }
    question.options.push({
      id: row.option_id,
      label: row.label,
      votes,
      // 分母为该题作答人数；无人作答时为 0（前端展示空态）
      share: answered > 0 ? Math.round((votes / answered) * 10000) / 10000 : 0,
    });
  }

  return Array.from(questions.values());
}

/**
 * 参与人数（同事务维护的 polls.submission_count，实时读取避免拿到旧对象）
 * 与最后提交时间。
 */
export async function getSummary(pollId: string): Promise<ResultsTotals> {
  const [poll, aggregate] = await Promise.all([
    prisma.poll.findUnique({ where: { id: pollId }, select: { submissionCount: true } }),
    prisma.submission.aggregate({
      where: { pollId },
      _max: { createdAt: true },
    }),
  ]);
  return {
    submissions: poll?.submissionCount ?? 0,
    lastSubmissionAt: aggregate._max.createdAt?.toISOString() ?? null,
  };
}

export type ResultsViewer = 'owner' | 'participant' | 'public';

/**
 * 结果可见性判定（架构 5.8 第 2–4 步）。
 * 第 1 步（有效管理 token）由调用方处理，返回 'owner'。
 */
export function resolveResultsViewer(
  poll: Pick<PollWithQuestions, 'resultsVisibility'>,
  hasValidSubmission: boolean,
): ResultsViewer | null {
  if (poll.resultsVisibility === 'ALWAYS') return 'public';
  if (poll.resultsVisibility === 'AFTER_SUBMIT' && hasValidSubmission) return 'participant';
  return null;
}

/** 组装结果响应；调用方已完成可见性判定 */
export async function buildResultsResponse(
  poll: PollWithQuestions,
  now: Date = new Date(),
): Promise<ResultsResponse> {
  const [questions, summary] = await Promise.all([
    aggregateQuestions(poll.id),
    getSummary(poll.id),
  ]);
  const status: EffectiveStatus = resolveStatus(poll, now);
  return {
    poll: {
      slug: poll.slug,
      title: poll.title,
      status,
      closesAt: poll.closesAt?.toISOString() ?? null,
      closedAt: poll.closedAt?.toISOString() ?? null,
      resultsVisibility: poll.resultsVisibility,
    },
    summary,
    questions,
  };
}

/** 断言当前访问者可看结果，否则 403 */
export function assertCanViewResults(viewer: ResultsViewer | null): ResultsViewer {
  if (!viewer) throw apiErrors.resultsForbidden();
  return viewer;
}

/** 管理页数据（架构 5.9）：投详情 + 统计 + 分享/管理链接 */
export async function buildManageResponse(
  poll: PollWithQuestions,
  token: string,
  now: Date = new Date(),
): Promise<ManageResponse> {
  const [questions, summary] = await Promise.all([
    aggregateQuestions(poll.id),
    getSummary(poll.id),
  ]);
  return {
    poll: {
      id: poll.id,
      slug: poll.slug,
      title: poll.title,
      description: poll.description,
      status: resolveStatus(poll, now),
      isAnonymous: poll.isAnonymous,
      allowMultipleSubmissions: poll.allowMultiple,
      resultsVisibility: poll.resultsVisibility,
      closesAt: poll.closesAt?.toISOString() ?? null,
      closedAt: poll.closedAt?.toISOString() ?? null,
      createdAt: poll.createdAt.toISOString(),
      submissionCount: poll.submissionCount,
      shareUrl: shareUrlFor(poll.slug),
      manageUrl: manageUrlFor(poll.id, token),
    },
    summary,
    questions,
  };
}
