/**
 * 投票领域服务：创建、读取、状态判定、截止与软删除（架构 3.2、4.6）。
 * 不感知 HTTP；页面（RSC）与接口层共用。
 */

import { Prisma } from '@prisma/client';
import type { Option, Poll, Question } from '@prisma/client';
import type { EffectiveStatus, PublicPoll } from '@/lib/types';
import type { NormalizedCreatePoll } from '../validation/schemas';
import { prisma } from '../db';
import { logger } from '../logger';
import { generateAdminToken, generateSlug, hashAdminToken } from '../tokens';
import { apiErrors } from '../http/errors';

export type PollWithQuestions = Poll & {
  questions: (Question & { options: Option[] })[];
};

const pollInclude = {
  questions: {
    orderBy: { position: 'asc' as const },
    include: { options: { orderBy: { position: 'asc' as const } } },
  },
};

/** 有效状态：DELETED > closedAt > closesAt <= now > ACTIVE（惰性判定，不依赖定时任务） */
export function resolveStatus(
  poll: Pick<Poll, 'status' | 'closedAt' | 'closesAt'>,
  now: Date = new Date(),
): EffectiveStatus {
  if (poll.status === 'DELETED') return 'deleted';
  if (poll.closedAt) return 'closed';
  if (poll.closesAt && poll.closesAt.getTime() <= now.getTime()) return 'closed';
  if (poll.status === 'CLOSED') return 'closed';
  return 'active';
}

function isUniqueViolation(error: unknown, field: string): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (error.code !== 'P2002') return false;
  const target = error.meta?.target;
  if (Array.isArray(target)) return target.includes(field);
  if (typeof target === 'string') return target.includes(field);
  return false;
}

/** 创建并发布（slug 冲突最多重试 3 次） */
export async function createPoll(
  input: NormalizedCreatePoll,
): Promise<{ poll: PollWithQuestions; manageToken: string }> {
  const manageToken = generateAdminToken();
  const adminTokenHash = hashAdminToken(manageToken);

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const slug = generateSlug();
    try {
      const poll = await prisma.poll.create({
        data: {
          slug,
          adminTokenHash,
          title: input.title,
          description: input.description,
          isAnonymous: input.isAnonymous,
          allowMultiple: input.allowMultipleSubmissions,
          resultsVisibility: input.resultsVisibility,
          closesAt: input.closesAt,
          questions: {
            create: input.questions.map((question, questionIndex) => ({
              position: questionIndex,
              title: question.title,
              type: question.type,
              required: question.required,
              options: {
                create: question.options.map((label, optionIndex) => ({
                  position: optionIndex,
                  label,
                })),
              },
            })),
          },
        },
        include: pollInclude,
      });
      return { poll, manageToken };
    } catch (error) {
      if (isUniqueViolation(error, 'slug')) {
        logger.warn({ attempt }, 'slug collision, retrying');
        continue;
      }
      throw error;
    }
  }

  logger.error('slug generation failed after retries');
  throw apiErrors.internal();
}

/** 按 slug 读取（包含题目与选项）；不存在返回 null */
export async function findPollBySlug(slug: string): Promise<PollWithQuestions | null> {
  return prisma.poll.findUnique({ where: { slug }, include: pollInclude });
}

/** 按 slug 读取，不存在抛 404、已删除抛 410 */
export async function getPublicPoll(slug: string): Promise<PollWithQuestions> {
  const poll = await findPollBySlug(slug);
  if (!poll) throw apiErrors.pollNotFound();
  if (poll.status === 'DELETED') throw apiErrors.pollDeleted();
  return poll;
}

/** 管理接口鉴权：按 (id, hash) 查询，不区分"id 不存在"与"token 错误" */
export async function getManagePoll(id: string, token: string): Promise<PollWithQuestions> {
  const poll = await prisma.poll.findFirst({
    where: { id, adminTokenHash: hashAdminToken(token) },
    include: pollInclude,
  });
  if (!poll) throw apiErrors.tokenInvalid();
  if (poll.status === 'DELETED') throw apiErrors.pollDeleted();
  return poll;
}

/** 校验管理 token 是否属于该投票（结果接口的白名单判定用，不抛错） */
export async function verifyManageToken(pollId: string, token: string | null): Promise<boolean> {
  if (!token) return false;
  const found = await prisma.poll.findFirst({
    where: { id: pollId, adminTokenHash: hashAdminToken(token) },
    select: { id: true },
  });
  return Boolean(found);
}

/** 提前截止（幂等） */
export async function closePoll(id: string, now: Date = new Date()): Promise<Poll> {
  const poll = await prisma.poll.findUnique({ where: { id } });
  if (!poll) throw apiErrors.tokenInvalid();
  if (poll.status === 'DELETED') throw apiErrors.pollDeleted();
  if (poll.status === 'CLOSED' || poll.closedAt) return poll;
  return prisma.poll.update({
    where: { id },
    data: { status: 'CLOSED', closedAt: now },
  });
}

/** 软删除（幂等），公共访问立即 410 */
export async function softDeletePoll(id: string, now: Date = new Date()): Promise<void> {
  const poll = await prisma.poll.findUnique({ where: { id } });
  if (!poll) throw apiErrors.tokenInvalid();
  if (poll.status === 'DELETED') return;
  await prisma.poll.update({
    where: { id },
    data: { status: 'DELETED', deletedAt: now, closedAt: poll.closedAt ?? now },
  });
}

/** DB 实体 → 公开视图（不含 id、submissionCount、任何参与者信息） */
export function toPublicPoll(poll: PollWithQuestions, now: Date = new Date()): PublicPoll {
  return {
    slug: poll.slug,
    title: poll.title,
    description: poll.description,
    status: resolveStatus(poll, now),
    isAnonymous: poll.isAnonymous,
    resultsVisibility: poll.resultsVisibility,
    closesAt: poll.closesAt?.toISOString() ?? null,
    closedAt: poll.closedAt?.toISOString() ?? null,
    createdAt: poll.createdAt.toISOString(),
    questions: poll.questions.map((question) => ({
      id: question.id,
      position: question.position,
      title: question.title,
      type: question.type,
      required: question.required,
      options: question.options.map((option) => ({
        id: option.id,
        position: option.position,
        label: option.label,
      })),
    })),
  };
}
