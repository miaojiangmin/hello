/** 集成测试公共工具：真实 Postgres + 每用例清库（架构 9.3） */

import { prisma } from '@/server/db';
import { createPoll, type PollWithQuestions } from '@/server/services/poll-service';
import type { NormalizedCreatePoll } from '@/server/validation/schemas';
import type { SubmitPayload } from '@/server/validation/schemas';

const databaseUrl = process.env.DATABASE_URL ?? '';
if (!databaseUrl.includes('voting_test')) {
  throw new Error(
    `集成测试必须使用独立的测试库（当前 DATABASE_URL=${databaseUrl}）。请指向 voting_test 后再运行。`,
  );
}

export async function resetDb(): Promise<void> {
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE answers, submissions, options, questions, polls, events RESTART IDENTITY CASCADE',
  );
}

export function pollInput(overrides: Partial<NormalizedCreatePoll> = {}): NormalizedCreatePoll {
  return {
    title: '周五团建去哪吃？',
    description: '本周五晚上，人均 100 内',
    isAnonymous: true,
    allowMultipleSubmissions: false,
    resultsVisibility: 'AFTER_SUBMIT',
    closesAt: null,
    questions: [
      {
        title: '去哪吃？',
        type: 'SINGLE',
        required: true,
        options: ['烧烤', '火锅', '日料'],
      },
      {
        title: '可参加的时间',
        type: 'MULTIPLE',
        required: true,
        options: ['周五 18:30', '周五 19:00', '周六 12:00'],
      },
    ],
    ...overrides,
  };
}

export async function seedPoll(overrides: Partial<NormalizedCreatePoll> = {}): Promise<{
  poll: PollWithQuestions;
  manageToken: string;
}> {
  const { poll, manageToken } = await createPoll(pollInput(overrides));
  const fresh = await prisma.poll.findUniqueOrThrow({
    where: { id: poll.id },
    include: {
      questions: {
        orderBy: { position: 'asc' },
        include: { options: { orderBy: { position: 'asc' } } },
      },
    },
  });
  return { poll: fresh, manageToken };
}

export function optionId(poll: PollWithQuestions, questionIndex: number, optionIndex: number): string {
  const question = poll.questions[questionIndex];
  const option = question?.options[optionIndex];
  if (!question || !option) throw new Error('题目或选项不存在');
  return option.id;
}

export function questionId(poll: PollWithQuestions, questionIndex: number): string {
  const question = poll.questions[questionIndex];
  if (!question) throw new Error('题目不存在');
  return question.id;
}

/** 按"每题选中第几个选项"构造提交负载 */
export function buildPayload(
  poll: PollWithQuestions,
  picks: number[][],
  idempotencyKey: string = crypto.randomUUID(),
): SubmitPayload {
  return {
    idempotencyKey,
    answers: picks
      .map((optionIndexes, questionIndex) => ({
        questionId: questionId(poll, questionIndex),
        optionIds: optionIndexes.map((index) => optionId(poll, questionIndex, index)),
      }))
      .filter((answer) => answer.optionIds.length > 0),
  };
}

export function submitContext(deviceId: string = crypto.randomUUID()) {
  return {
    deviceId,
    ipHash: 'a'.repeat(64),
    uaHash: 'b'.repeat(64),
  };
}

export { prisma };
