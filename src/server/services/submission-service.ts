/**
 * 提交服务：校验 → 幂等 → 去重 → 事务落库（架构 3.4、5.7、6.4）。
 * 所有业务失败都以 ApiError 抛出，由接口层映射为统一错误结构。
 */

import { Prisma } from '@prisma/client';
import type { ApiErrorField } from '../http/errors';
import { apiErrors } from '../http/errors';
import { prisma } from '../db';
import { logger } from '../logger';
import { dedupeKeyFor } from '../tokens';
import type { SubmitPayload } from '../validation/schemas';
import { findPollBySlug, resolveStatus, type PollWithQuestions } from './poll-service';

export interface SubmitContext {
  deviceId: string;
  ipHash: string;
  uaHash: string;
  now?: Date;
}

export interface SubmitResult {
  submissionId: string;
  pollId: string;
  replayed: boolean;
  /** 提交后是否可查看结果（用于成功页文案与跳转） */
  resultsAvailable: boolean;
}

interface ValidatedAnswer {
  questionId: string;
  optionIds: string[];
}

class AnswerValidationError extends Error {
  readonly fields: ApiErrorField[];
  constructor(fields: ApiErrorField[]) {
    super('提交内容校验失败');
    this.fields = fields;
  }
}

/** 校验答案归属、单选题数量、必答题是否作答（结构校验由 zod 完成） */
export function validateAnswers(
  poll: PollWithQuestions,
  answers: SubmitPayload['answers'],
): ValidatedAnswer[] {
  const fields: ApiErrorField[] = [];
  const questions = new Map(poll.questions.map((q) => [q.id, q]));
  const optionsByQuestion = new Map<string, Set<string>>();
  for (const question of poll.questions) {
    optionsByQuestion.set(question.id, new Set(question.options.map((o) => o.id)));
  }

  const answered = new Map<string, string[]>();
  answers.forEach((answer, index) => {
    const question = questions.get(answer.questionId);
    if (!question) {
      fields.push({
        path: `answers[${index}].questionId`,
        code: 'UNKNOWN_QUESTION',
        questionId: answer.questionId,
        message: '题目不存在，请刷新页面后重试',
      });
      return;
    }
    if (answered.has(question.id)) {
      fields.push({
        path: `answers[${index}].optionIds`,
        code: 'DUPLICATE_QUESTION',
        questionId: question.id,
        message: '同一题不能重复提交答案',
      });
      return;
    }
    const allowedOptions = optionsByQuestion.get(question.id) ?? new Set<string>();
    const uniqueOptionIds = Array.from(new Set(answer.optionIds));
    if (uniqueOptionIds.length !== answer.optionIds.length) {
      fields.push({
        path: `answers[${index}].optionIds`,
        code: 'DUPLICATE_OPTION',
        questionId: question.id,
        message: '同一选项不能重复选择',
      });
      return;
    }
    const invalid = uniqueOptionIds.filter((optionId) => !allowedOptions.has(optionId));
    if (invalid.length > 0) {
      fields.push({
        path: `answers[${index}].optionIds`,
        code: 'INVALID_OPTION',
        questionId: question.id,
        message: '选项不属于该题目，请刷新页面后重试',
      });
      return;
    }
    answered.set(question.id, uniqueOptionIds);
  });

  poll.questions.forEach((question, index) => {
    const selected = answered.get(question.id);
    const label = `第 ${index + 1} 题${question.title ? `「${question.title}」` : ''}`;
    if (question.type === 'SINGLE') {
      if (selected && selected.length !== 1) {
        fields.push({
          path: `answers[${index}].optionIds`,
          code: 'SINGLE_SELECT',
          questionId: question.id,
          message: `${label}为单选，请只选择 1 项`,
        });
      }
    }
    if (question.required && (!selected || selected.length === 0)) {
      fields.push({
        path: `answers[${index}].optionIds`,
        code: 'REQUIRED',
        questionId: question.id,
        message: `${label}为必答题，请选择后提交`,
      });
    }
  });

  if (fields.length > 0) throw new AnswerValidationError(fields);

  return Array.from(answered.entries()).map(([questionId, optionIds]) => ({ questionId, optionIds }));
}

function isUniqueViolation(error: unknown): { target: string } | null {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return null;
  if (error.code !== 'P2002') return null;
  const rawTarget = error.meta?.target;
  const target = Array.isArray(rawTarget)
    ? rawTarget.join(',')
    : typeof rawTarget === 'string'
      ? rawTarget
      : '';
  return { target };
}

/** 提交作答 */
export async function submitAnswers(
  slug: string,
  payload: SubmitPayload,
  context: SubmitContext,
): Promise<SubmitResult> {
  const now = context.now ?? new Date();
  const poll = await findPollBySlug(slug);
  if (!poll) throw apiErrors.pollNotFound();

  const status = resolveStatus(poll, now);
  if (status === 'deleted') throw apiErrors.pollDeleted();
  if (status === 'closed') throw apiErrors.pollClosed();

  let validated: ValidatedAnswer[];
  try {
    validated = validateAnswers(poll, payload.answers);
  } catch (error) {
    if (error instanceof AnswerValidationError) {
      throw apiErrors.validationFailed('提交内容校验失败', error.fields);
    }
    throw error;
  }

  const dedupeKey = poll.allowMultiple ? null : dedupeKeyFor(poll.id, context.deviceId);
  const resultsAvailable = poll.resultsVisibility !== 'OWNER_ONLY';

  try {
    const submission = await prisma.$transaction(async (tx) => {
      const created = await tx.submission.create({
        data: {
          pollId: poll.id,
          idempotencyKey: payload.idempotencyKey,
          dedupeKey,
          ipHash: context.ipHash,
          uaHash: context.uaHash,
          createdAt: now,
        },
      });
      if (validated.length > 0) {
        await tx.answer.createMany({
          data: validated.flatMap((answer) =>
            answer.optionIds.map((optionId) => ({
              submissionId: created.id,
              questionId: answer.questionId,
              optionId,
            })),
          ),
        });
      }
      await tx.poll.update({
        where: { id: poll.id },
        data: { submissionCount: { increment: 1 } },
      });
      return created;
    });

    return { submissionId: submission.id, pollId: poll.id, replayed: false, resultsAvailable };
  } catch (error) {
    const violation = isUniqueViolation(error);
    if (!violation) throw error;

    if (violation.target.includes('idempotency')) {
      const existing = await prisma.submission.findFirst({
        where: { pollId: poll.id, idempotencyKey: payload.idempotencyKey },
      });
      if (existing) {
        return {
          submissionId: existing.id,
          pollId: poll.id,
          replayed: true,
          resultsAvailable,
        };
      }
    }

    if (violation.target.includes('dedupe')) {
      logger.info({ pollId: poll.id }, 'duplicate submission blocked by dedupe key');
      throw apiErrors.alreadySubmitted();
    }

    logger.error({ pollId: poll.id, target: violation.target }, 'unexpected unique violation');
    throw apiErrors.internal();
  }
}

/** 校验某次提交是否属于该投票（结果可见性判定用） */
export async function hasValidSubmission(
  pollId: string,
  submissionId: string | null,
): Promise<boolean> {
  if (!submissionId) return false;
  const found = await prisma.submission.findFirst({
    where: { id: submissionId, pollId },
    select: { id: true },
  });
  return Boolean(found);
}
