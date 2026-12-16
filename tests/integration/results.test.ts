import { beforeEach, describe, expect, it } from 'vitest';
import { submitAnswers } from '@/server/services/submission-service';
import {
  aggregateQuestions,
  buildManageResponse,
  buildResultsResponse,
  resolveResultsViewer,
} from '@/server/services/result-service';
import { buildPayload, prisma, resetDb, seedPoll, submitContext } from './helpers';

beforeEach(async () => {
  await resetDb();
});

describe('结果统计口径（AC-07）', () => {
  it('单选占比合计 100%，多选给出 totalSelections', async () => {
    const { poll } = await seedPoll();

    // 3 次提交：单选 B,B,A；多选 [X,Y],[X],[Y,Z]
    await submitAnswers(poll.slug, buildPayload(poll, [[1], [0, 1]]), submitContext());
    await submitAnswers(poll.slug, buildPayload(poll, [[1], [0]]), submitContext());
    await submitAnswers(poll.slug, buildPayload(poll, [[0], [1, 2]]), submitContext());

    const questions = await aggregateQuestions(poll.id);
    expect(questions).toHaveLength(2);

    const single = questions[0]!;
    expect(single.type).toBe('SINGLE');
    expect(single.answered).toBe(3);
    expect(single.totalSelections).toBe(3);
    // 按票数降序：火锅 2 > 烧烤 1 > 日料 0
    expect(single.options.map((o) => [o.label, o.votes])).toEqual([
      ['火锅', 2],
      ['烧烤', 1],
      ['日料', 0],
    ]);
    expect(single.options[0]?.share).toBeCloseTo(2 / 3, 4);
    expect(single.options.reduce((sum, option) => sum + option.share, 0)).toBeCloseTo(1, 4);

    const multiple = questions[1]!;
    expect(multiple.type).toBe('MULTIPLE');
    expect(multiple.answered).toBe(3);
    expect(multiple.totalSelections).toBe(5);
    expect(multiple.options.map((o) => [o.label, o.votes])).toEqual([
      ['周五 18:30', 2],
      ['周五 19:00', 2],
      ['周六 12:00', 1],
    ]);
    // 多选占比分母为该题作答人数，可超过 100%
    expect(multiple.options[0]?.share).toBeCloseTo(2 / 3, 4);
  });

  it('无人提交时 answered/share 均为 0', async () => {
    const { poll } = await seedPoll();
    const questions = await aggregateQuestions(poll.id);
    expect(questions).toHaveLength(2);
    for (const question of questions) {
      expect(question.answered).toBe(0);
      expect(question.totalSelections).toBe(0);
      expect(question.options.every((option) => option.votes === 0 && option.share === 0)).toBe(
        true,
      );
    }
  });

  it('选答题未作答时不进入该题分母', async () => {
    const { poll } = await seedPoll({
      questions: [
        { title: '必答题', type: 'SINGLE', required: true, options: ['A', 'B'] },
        { title: '选答题', type: 'SINGLE', required: false, options: ['C', 'D'] },
      ],
    });

    await submitAnswers(poll.slug, buildPayload(poll, [[0], [0]]), submitContext());
    await submitAnswers(poll.slug, buildPayload(poll, [[1]]), submitContext());

    const questions = await aggregateQuestions(poll.id);
    expect(questions[0]?.answered).toBe(2);
    expect(questions[1]?.answered).toBe(1);
    expect(questions[1]?.options[0]?.share).toBe(1);
  });

  it('统计与原始记录一致（计数校准）', async () => {
    const { poll } = await seedPoll();
    for (let i = 0; i < 5; i += 1) {
      await submitAnswers(poll.slug, buildPayload(poll, [[i % 3], [0]]), submitContext());
    }
    const fresh = await prisma.poll.findUniqueOrThrow({ where: { id: poll.id } });
    const count = await prisma.submission.count({ where: { pollId: poll.id } });
    expect(fresh.submissionCount).toBe(count);
    expect(fresh.submissionCount).toBe(5);

    const [question] = await aggregateQuestions(poll.id);
    expect(question?.answered).toBe(5);
  });

  it('结果响应包含状态与最后提交时间', async () => {
    const { poll } = await seedPoll();
    await submitAnswers(poll.slug, buildPayload(poll, [[0], [0]]), submitContext());

    const response = await buildResultsResponse(poll);
    expect(response.poll.status).toBe('active');
    expect(response.poll.resultsVisibility).toBe('AFTER_SUBMIT');
    expect(response.summary.submissions).toBe(1);
    expect(response.summary.lastSubmissionAt).toBeTruthy();
    expect(response.questions[0]?.answered).toBe(1);
  });
});

describe('结果可见性（AC-04）', () => {
  const base = { resultsVisibility: 'AFTER_SUBMIT' as const };

  it('OWNER_ONLY 对参与者一律不可见', () => {
    expect(resolveResultsViewer({ resultsVisibility: 'OWNER_ONLY' }, true)).toBeNull();
    expect(resolveResultsViewer({ resultsVisibility: 'OWNER_ONLY' }, false)).toBeNull();
  });

  it('AFTER_SUBMIT 仅在已提交后可见', () => {
    expect(resolveResultsViewer(base, false)).toBeNull();
    expect(resolveResultsViewer(base, true)).toBe('participant');
  });

  it('ALWAYS 始终可见', () => {
    expect(resolveResultsViewer({ resultsVisibility: 'ALWAYS' }, false)).toBe('public');
  });
});

describe('管理响应（AC-03、AC-07）', () => {
  it('包含分享/管理链接与统计', async () => {
    const { poll, manageToken } = await seedPoll();
    const response = await buildManageResponse(poll, manageToken);

    expect(response.poll.shareUrl).toContain(`/v/${poll.slug}`);
    expect(response.poll.shareUrl).not.toContain('#t=');
    expect(response.poll.manageUrl).toContain(`/manage/${poll.id}#t=`);
    expect(response.poll.manageUrl).toContain(manageToken);
    expect(response.poll.submissionCount).toBe(0);
    expect(response.questions).toHaveLength(2);
  });
});
