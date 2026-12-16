import { describe, expect, it } from 'vitest';
import {
  isValidSlug,
  sanitizeEventProps,
  submitPayloadSchema,
  validateCreatePoll,
} from '@/server/validation/schemas';
import { eventPayloadSchema } from '@/server/validation/schemas';

const NOW = new Date('2026-12-16T08:00:00.000Z');

function basePayload(overrides: Record<string, unknown> = {}) {
  return {
    title: '周五团建去哪吃？',
    description: '本周五晚上，人均 100 内',
    isAnonymous: true,
    allowMultipleSubmissions: false,
    resultsVisibility: 'AFTER_SUBMIT',
    closesAt: null,
    questions: [
      { title: '去哪吃？', type: 'single', required: true, options: ['烧烤', '火锅'] },
    ],
    ...overrides,
  };
}

function messages(result: ReturnType<typeof validateCreatePoll>): string[] {
  return result.ok ? [] : result.issues.map((item) => item.message);
}

function paths(result: ReturnType<typeof validateCreatePoll>): string[] {
  return result.ok ? [] : result.issues.map((item) => item.path.join('.'));
}

describe('创建投票校验（AC-06）', () => {
  it('合法输入通过并归一化', () => {
    const result = validateCreatePoll(basePayload(), NOW);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.title).toBe('周五团建去哪吃？');
    expect(result.data.questions[0]?.type).toBe('SINGLE');
    expect(result.data.closesAt).toBeNull();
  });

  it('标题为空时报错并定位到 title', () => {
    const result = validateCreatePoll(basePayload({ title: '   ' }), NOW);
    expect(result.ok).toBe(false);
    expect(paths(result)).toContain('title');
    expect(messages(result)).toContain('请填写标题');
  });

  it('标题超过 100 字报错', () => {
    const result = validateCreatePoll(basePayload({ title: '标'.repeat(101) }), NOW);
    expect(result.ok).toBe(false);
    expect(messages(result).join()).toContain('标题不能超过 100 字');
  });

  it('说明超过 500 字报错', () => {
    const result = validateCreatePoll(basePayload({ description: '说'.repeat(501) }), NOW);
    expect(result.ok).toBe(false);
    expect(paths(result)).toContain('description');
  });

  it('说明为空串归一化为 null', () => {
    const result = validateCreatePoll(basePayload({ description: '   ' }), NOW);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.description).toBeNull();
  });

  it('题目数量必须在 1–10 之间', () => {
    const empty = validateCreatePoll(basePayload({ questions: [] }), NOW);
    expect(empty.ok).toBe(false);

    const tooMany = validateCreatePoll(
      basePayload({
        questions: Array.from({ length: 11 }, (_, i) => ({
          title: `第 ${i + 1} 题`,
          type: 'single',
          required: true,
          options: ['A', 'B'],
        })),
      }),
      NOW,
    );
    expect(tooMany.ok).toBe(false);
  });

  it('题目文字为空时定位到具体题目', () => {
    const result = validateCreatePoll(
      basePayload({
        questions: [
          { title: '', type: 'single', required: true, options: ['A', 'B'] },
        ],
      }),
      NOW,
    );
    expect(result.ok).toBe(false);
    expect(paths(result)).toContain('questions.0.title');
    expect(messages(result)).toContain('第 1 题的题目不能为空');
  });

  it('选项少于 2 个报错（AC-06）', () => {
    const result = validateCreatePoll(
      basePayload({
        questions: [{ title: '题目', type: 'single', required: true, options: ['A'] }],
      }),
      NOW,
    );
    expect(result.ok).toBe(false);
    expect(paths(result)).toContain('questions.0.options');
  });

  it('选项超过 10 个报错', () => {
    const result = validateCreatePoll(
      basePayload({
        questions: [
          {
            title: '题目',
            type: 'multiple',
            required: true,
            options: Array.from({ length: 11 }, (_, i) => `选项${i}`),
          },
        ],
      }),
      NOW,
    );
    expect(result.ok).toBe(false);
  });

  it('空选项与超长选项报错', () => {
    const result = validateCreatePoll(
      basePayload({
        questions: [
          { title: '题目', type: 'single', required: true, options: ['A', '  ', '选'.repeat(81)] },
        ],
      }),
      NOW,
    );
    expect(result.ok).toBe(false);
    expect(paths(result)).toContain('questions.0.options.1');
    expect(paths(result)).toContain('questions.0.options.2');
  });

  it('同题选项重复（含全角/半角）报错', () => {
    const result = validateCreatePoll(
      basePayload({
        questions: [
          { title: '题目', type: 'single', required: true, options: ['ＡＢＣ', 'ABC'] },
        ],
      }),
      NOW,
    );
    expect(result.ok).toBe(false);
    expect(messages(result)).toContain('第 1 题的选项不能重复');
  });

  it('截止时间必须晚于当前时间（服务端时间）', () => {
    const past = validateCreatePoll(
      basePayload({ closesAt: '2026-12-16T07:59:00.000Z' }),
      NOW,
    );
    expect(past.ok).toBe(false);
    expect(messages(past)).toContain('截止时间必须晚于当前时间');

    const future = validateCreatePoll(
      basePayload({ closesAt: '2026-12-20T10:00:00.000Z' }),
      NOW,
    );
    expect(future.ok).toBe(true);
    if (future.ok) expect(future.data.closesAt?.toISOString()).toBe('2026-12-20T10:00:00.000Z');
  });

  it('题型非法报错', () => {
    const result = validateCreatePoll(
      basePayload({
        questions: [{ title: '题目', type: 'text', required: true, options: ['A', 'B'] }],
      }),
      NOW,
    );
    expect(result.ok).toBe(false);
    expect(paths(result)).toContain('questions.0.type');
  });

  it('结果可见性非法报错', () => {
    const result = validateCreatePoll(basePayload({ resultsVisibility: 'EVERYONE' }), NOW);
    expect(result.ok).toBe(false);
    expect(paths(result)).toContain('resultsVisibility');
  });

  it('控制字符被清理，换行在说明中保留', () => {
    const result = validateCreatePoll(
      basePayload({
        title: '标\u0000题',
        description: '第一行\n第二行',
      }),
      NOW,
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.title).toBe('标 题');
    expect(result.data.description).toBe('第一行\n第二行');
  });

  it('非对象负载直接失败', () => {
    expect(validateCreatePoll('abc', NOW).ok).toBe(false);
    expect(validateCreatePoll(null, NOW).ok).toBe(false);
  });
});

describe('提交负载结构校验', () => {
  it('接受合法结构', () => {
    const parsed = submitPayloadSchema.safeParse({
      idempotencyKey: '1c9a7f3e-5b2d-4c8a-9e1f-0a2b3c4d5e6f',
      answers: [
        {
          questionId: '0b6b3a76-2b1e-4c6a-9c6e-3f0f2a1b7c11',
          optionIds: ['a1b2c3d4-0000-4000-8000-000000000001'],
        },
      ],
    });
    expect(parsed.success).toBe(true);
  });

  it('拒绝缺幂等键 / 非法 UUID', () => {
    expect(submitPayloadSchema.safeParse({ answers: [] }).success).toBe(false);
    expect(
      submitPayloadSchema.safeParse({
        idempotencyKey: '1c9a7f3e-5b2d-4c8a-9e1f-0a2b3c4d5e6f',
        answers: [{ questionId: 'not-a-uuid', optionIds: [] }],
      }).success,
    ).toBe(false);
  });
});

describe('事件白名单', () => {
  it('仅接受 5 个白名单事件名', () => {
    expect(eventPayloadSchema.safeParse({ name: 'poll_viewed' }).success).toBe(true);
    expect(eventPayloadSchema.safeParse({ name: 'hack' }).success).toBe(false);
  });

  it('props 只保留白名单键且裁剪长度', () => {
    const props = sanitizeEventProps('poll_published', {
      questionCount: 3,
      visibility: 'AFTER_SUBMIT',
      hasDeadline: true,
      answerText: '敏感答案',
      nested: { a: 1 },
    });
    expect(props).toEqual({
      questionCount: 3,
      visibility: 'AFTER_SUBMIT',
      hasDeadline: true,
    });
  });
});

describe('slug 格式校验', () => {
  it('只接受 10 位 Base62', () => {
    expect(isValidSlug('K7mQ2xR9pA')).toBe(true);
    expect(isValidSlug('K7mQ2xR9p')).toBe(false);
    expect(isValidSlug('K7mQ2xR9p!')).toBe(false);
    expect(isValidSlug(undefined)).toBe(false);
  });
});
