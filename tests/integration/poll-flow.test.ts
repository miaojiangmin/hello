import { beforeEach, describe, expect, it } from 'vitest';
import { SLUG_PATTERN } from '@/lib/constants';
import { ApiError } from '@/server/http/errors';
import {
  closePoll,
  findPollBySlug,
  getManagePoll,
  toPublicPoll,
  verifyManageToken,
} from '@/server/services/poll-service';
import { submitAnswers } from '@/server/services/submission-service';
import {
  buildPayload,
  prisma,
  resetDb,
  seedPoll,
  submitContext,
} from './helpers';

beforeEach(async () => {
  await resetDb();
});

describe('创建与读取（AC-01、AC-02）', () => {
  it('创建后 slug 合规、token 只存哈希、结构完整', async () => {
    const { poll, manageToken } = await seedPoll();

    expect(poll.slug).toMatch(SLUG_PATTERN);
    expect(poll.adminTokenHash).toHaveLength(64);
    expect(poll.adminTokenHash).not.toContain(manageToken);
    expect(poll.submissionCount).toBe(0);
    expect(poll.questions).toHaveLength(2);
    expect(poll.questions[0]?.type).toBe('SINGLE');
    expect(poll.questions[1]?.type).toBe('MULTIPLE');
    expect(poll.questions[0]?.position).toBe(0);
    expect(poll.questions[1]?.options.map((o) => o.label)).toEqual([
      '周五 18:30',
      '周五 19:00',
      '周六 12:00',
    ]);

    const publicView = toPublicPoll(poll);
    expect(publicView.status).toBe('active');
    expect(publicView).not.toHaveProperty('id');
    expect(publicView.questions[0]).not.toHaveProperty('pollId');
  });

  it('空说明归一化为 null', async () => {
    const { poll } = await seedPoll({ description: null });
    expect(poll.description).toBeNull();
  });

  it('按 slug 可查到，随机 slug 查不到', async () => {
    const { poll } = await seedPoll();
    expect((await findPollBySlug(poll.slug))?.id).toBe(poll.id);
    expect(await findPollBySlug('ZZZZZZZZZZ')).toBeNull();
  });
});

describe('提交（AC-04、AC-06、AC-08）', () => {
  it('提交成功：计数 +1、答案落库、去重键写入', async () => {
    const { poll } = await seedPoll();
    const payload = buildPayload(poll, [[1], [0, 1]]);

    const result = await submitAnswers(poll.slug, payload, submitContext());
    expect(result.replayed).toBe(false);
    expect(result.resultsAvailable).toBe(true);

    const fresh = await prisma.poll.findUniqueOrThrow({ where: { id: poll.id } });
    expect(fresh.submissionCount).toBe(1);

    const answers = await prisma.answer.findMany({ where: { submissionId: result.submissionId } });
    expect(answers).toHaveLength(3);

    const submission = await prisma.submission.findUniqueOrThrow({
      where: { id: result.submissionId },
    });
    expect(submission.dedupeKey).toHaveLength(64);
    expect(submission.ipHash).toHaveLength(64);
  });

  it('同一幂等键重放不重复计数（AC-08）', async () => {
    const { poll } = await seedPoll();
    const payload = buildPayload(poll, [[0], [0]]);
    const context = submitContext();

    const first = await submitAnswers(poll.slug, payload, context);
    const replay = await submitAnswers(poll.slug, payload, context);

    expect(replay.replayed).toBe(true);
    expect(replay.submissionId).toBe(first.submissionId);

    const fresh = await prisma.poll.findUniqueOrThrow({ where: { id: poll.id } });
    expect(fresh.submissionCount).toBe(1);
    expect(await prisma.submission.count({ where: { pollId: poll.id } })).toBe(1);
  });

  it('同设备换幂等键被去重拦截（AC-08）', async () => {
    const { poll } = await seedPoll();
    const deviceId = crypto.randomUUID();

    await submitAnswers(poll.slug, buildPayload(poll, [[0], [0]]), submitContext(deviceId));

    await expect(
      submitAnswers(poll.slug, buildPayload(poll, [[1], [1]]), submitContext(deviceId)),
    ).rejects.toMatchObject({ code: 'ALREADY_SUBMITTED', status: 409 });

    const fresh = await prisma.poll.findUniqueOrThrow({ where: { id: poll.id } });
    expect(fresh.submissionCount).toBe(1);
  });

  it('允许重复提交时可多次计数，且不写去重键', async () => {
    const { poll } = await seedPoll({ allowMultipleSubmissions: true });
    const deviceId = crypto.randomUUID();

    await submitAnswers(poll.slug, buildPayload(poll, [[0], [0]]), submitContext(deviceId));
    await submitAnswers(poll.slug, buildPayload(poll, [[1], [1]]), submitContext(deviceId));

    const fresh = await prisma.poll.findUniqueOrThrow({ where: { id: poll.id } });
    expect(fresh.submissionCount).toBe(2);
    const submissions = await prisma.submission.findMany({ where: { pollId: poll.id } });
    expect(submissions.every((item) => item.dedupeKey === null)).toBe(true);
  });

  it('必答题未作答返回 422 并定位到题目（AC-06）', async () => {
    const { poll } = await seedPoll();
    const payload = { idempotencyKey: crypto.randomUUID(), answers: [] };

    try {
      await submitAnswers(poll.slug, payload, submitContext());
      throw new Error('应当抛出校验错误');
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      const apiError = error as ApiError;
      expect(apiError.status).toBe(422);
      expect(apiError.code).toBe('VALIDATION_FAILED');
      expect(apiError.fields).toHaveLength(2);
      expect(apiError.fields?.[0]?.questionId).toBe(poll.questions[0]?.id);
      expect(apiError.fields?.[0]?.code).toBe('REQUIRED');
    }

    expect(await prisma.submission.count({ where: { pollId: poll.id } })).toBe(0);
  });

  it('单选题选多项 / 选项不属于该题 均返回 422', async () => {
    const { poll } = await seedPoll();

    const singleTwo = buildPayload(poll, [[0, 1], [0]]);
    await expect(submitAnswers(poll.slug, singleTwo, submitContext())).rejects.toMatchObject({
      status: 422,
    });

    const wrongOption = buildPayload(poll, [[0], [0]]);
    wrongOption.answers[0]!.optionIds = [poll.questions[1]!.options[0]!.id];
    await expect(submitAnswers(poll.slug, wrongOption, submitContext())).rejects.toMatchObject({
      status: 422,
    });

    const unknownQuestion = buildPayload(poll, [[0], [0]]);
    unknownQuestion.answers.push({
      questionId: crypto.randomUUID(),
      optionIds: [poll.questions[0]!.options[0]!.id],
    });
    await expect(submitAnswers(poll.slug, unknownQuestion, submitContext())).rejects.toMatchObject({
      status: 422,
    });
  });

  it('截止后拒绝提交（AC-05）', async () => {
    const { poll } = await seedPoll({ closesAt: new Date(Date.now() - 60_000) });

    await expect(
      submitAnswers(poll.slug, buildPayload(poll, [[0], [0]]), submitContext()),
    ).rejects.toMatchObject({ code: 'POLL_CLOSED', status: 409 });

    expect(await prisma.submission.count({ where: { pollId: poll.id } })).toBe(0);
  });

  it('提前截止后拒绝提交（AC-09）', async () => {
    const { poll } = await seedPoll();
    await submitAnswers(poll.slug, buildPayload(poll, [[0], [0]]), submitContext());

    await closePoll(poll.id);

    await expect(
      submitAnswers(poll.slug, buildPayload(poll, [[1], [1]]), submitContext()),
    ).rejects.toMatchObject({ code: 'POLL_CLOSED' });
  });

  it('已删除的投票返回 410（AC-10）', async () => {
    const { poll } = await seedPoll();
    await prisma.poll.update({
      where: { id: poll.id },
      data: { status: 'DELETED', deletedAt: new Date() },
    });

    await expect(
      submitAnswers(poll.slug, buildPayload(poll, [[0], [0]]), submitContext()),
    ).rejects.toMatchObject({ code: 'POLL_DELETED', status: 410 });
  });

  it('不存在的 slug 返回 404', async () => {
    await expect(
      submitAnswers('ZZZZZZZZZZ', {
        idempotencyKey: crypto.randomUUID(),
        answers: [],
      }, submitContext()),
    ).rejects.toMatchObject({ code: 'POLL_NOT_FOUND', status: 404 });
  });
});

describe('管理凭证（AC-03）', () => {
  it('正确 token 可读，错误 token 返回 401', async () => {
    const { poll, manageToken } = await seedPoll();

    const managed = await getManagePoll(poll.id, manageToken);
    expect(managed.id).toBe(poll.id);
    expect(await verifyManageToken(poll.id, manageToken)).toBe(true);
    expect(await verifyManageToken(poll.id, `${manageToken}x`)).toBe(false);
    expect(await verifyManageToken(poll.id, null)).toBe(false);

    await expect(getManagePoll(poll.id, 'wrong-token')).rejects.toMatchObject({
      code: 'TOKEN_INVALID',
      status: 401,
    });
  });

  it('用不存在 id 查询同样返回 401（防探测）', async () => {
    const { manageToken } = await seedPoll();
    await expect(
      getManagePoll('00000000-0000-4000-8000-000000000000', manageToken),
    ).rejects.toMatchObject({ code: 'TOKEN_INVALID', status: 401 });
  });

  it('提前截止幂等（AC-09）', async () => {
    const { poll } = await seedPoll();
    const first = await closePoll(poll.id);
    const second = await closePoll(poll.id);
    expect(first.status).toBe('CLOSED');
    expect(second.closedAt?.toISOString()).toBe(first.closedAt?.toISOString());
  });

  it('删除后管理接口返回 410', async () => {
    const { poll, manageToken } = await seedPoll();
    await prisma.poll.update({
      where: { id: poll.id },
      data: { status: 'DELETED', deletedAt: new Date() },
    });
    await expect(getManagePoll(poll.id, manageToken)).rejects.toMatchObject({
      code: 'POLL_DELETED',
      status: 410,
    });
  });
});
