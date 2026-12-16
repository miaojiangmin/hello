/**
 * 前后端共用 zod schema（架构 3.3-3、5.5）。
 * 客户端做即时校验，服务端用同一份规则复校验，避免规则漂移。
 */

import { z } from 'zod';
import {
  DESC_MAX,
  OPTIONS_MAX,
  OPTIONS_MIN,
  OPTION_LABEL_MAX,
  QUESTIONS_MAX,
  QUESTIONS_MIN,
  QUESTION_TITLE_MAX,
  RESULT_VISIBILITY_VALUES,
  SLUG_PATTERN,
  TITLE_MAX,
  EVENT_NAMES,
  EVENT_PROP_WHITELIST,
  type EventName,
} from '@/lib/constants';
import type { ApiErrorField } from '@/server/http/errors';

/** 单行文本：NFC 归一（保留中文全角标点）+ 去控制字符 + 折叠空白 */
export function normalizeSingleLine(input: string): string {
  return input
    .normalize('NFC')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 多行文本：保留换行，去控制字符 */
export function normalizeMultiLine(input: string): string {
  return input
    .normalize('NFC')
    .replace(/\r\n/g, '\n')
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '')
    .trim();
}

/** 选项去重比较用：NFKC + 折叠空白 + 小写（架构 4.3） */
function optionDedupeKey(label: string): string {
  return label.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
}

function charLength(value: string): number {
  return Array.from(value).length;
}

export function isValidSlug(slug: string | undefined | null): slug is string {
  return typeof slug === 'string' && SLUG_PATTERN.test(slug);
}

export interface NormalizedQuestion {
  title: string;
  type: 'SINGLE' | 'MULTIPLE';
  required: boolean;
  options: string[];
}

export interface NormalizedCreatePoll {
  title: string;
  description: string | null;
  isAnonymous: boolean;
  allowMultipleSubmissions: boolean;
  resultsVisibility: (typeof RESULT_VISIBILITY_VALUES)[number];
  closesAt: Date | null;
  questions: NormalizedQuestion[];
}

type FieldIssue = { path: (string | number)[]; message: string };

function issue(path: (string | number)[], message: string): FieldIssue {
  return { path, message };
}

/**
 * 创建投票的完整校验 + 归一化。
 * now 可注入，便于单测固定时间。
 */
export function validateCreatePoll(
  input: unknown,
  now: Date = new Date(),
): { ok: true; data: NormalizedCreatePoll } | { ok: false; issues: FieldIssue[] } {
  const issues: FieldIssue[] = [];

  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return { ok: false, issues: [issue([], '请求内容格式不正确')] };
  }
  const raw = input as Record<string, unknown>;

  // ---- 标题 ----
  const titleRaw = typeof raw.title === 'string' ? normalizeSingleLine(raw.title) : '';
  if (!titleRaw) {
    issues.push(issue(['title'], '请填写标题'));
  } else if (charLength(titleRaw) > TITLE_MAX) {
    issues.push(issue(['title'], `标题不能超过 ${TITLE_MAX} 字`));
  }

  // ---- 说明 ----
  let description: string | null = null;
  if (raw.description != null) {
    if (typeof raw.description !== 'string') {
      issues.push(issue(['description'], '说明格式不正确'));
    } else {
      const normalized = normalizeMultiLine(raw.description);
      if (charLength(normalized) > DESC_MAX) {
        issues.push(issue(['description'], `说明不能超过 ${DESC_MAX} 字`));
      } else {
        description = normalized || null;
      }
    }
  }

  // ---- 设置项 ----
  const isAnonymous = typeof raw.isAnonymous === 'boolean' ? raw.isAnonymous : true;
  const allowMultipleSubmissions =
    typeof raw.allowMultipleSubmissions === 'boolean' ? raw.allowMultipleSubmissions : false;

  let resultsVisibility: NormalizedCreatePoll['resultsVisibility'] = 'AFTER_SUBMIT';
  if (raw.resultsVisibility !== undefined) {
    if (
      typeof raw.resultsVisibility === 'string' &&
      (RESULT_VISIBILITY_VALUES as readonly string[]).includes(raw.resultsVisibility)
    ) {
      resultsVisibility = raw.resultsVisibility as NormalizedCreatePoll['resultsVisibility'];
    } else {
      issues.push(issue(['resultsVisibility'], '结果可见性取值不合法'));
    }
  }

  // ---- 截止时间 ----
  let closesAt: Date | null = null;
  if (raw.closesAt != null && raw.closesAt !== '') {
    if (typeof raw.closesAt !== 'string') {
      issues.push(issue(['closesAt'], '截止时间格式不正确'));
    } else {
      const parsed = new Date(raw.closesAt);
      if (Number.isNaN(parsed.getTime())) {
        issues.push(issue(['closesAt'], '截止时间格式不正确'));
      } else if (parsed.getTime() <= now.getTime()) {
        issues.push(issue(['closesAt'], '截止时间必须晚于当前时间'));
      } else {
        closesAt = parsed;
      }
    }
  }

  // ---- 题目 ----
  const questionsRaw = raw.questions;
  const questions: NormalizedQuestion[] = [];
  if (!Array.isArray(questionsRaw)) {
    issues.push(issue(['questions'], '请至少添加 1 道题目，最多 10 道'));
  } else if (
    questionsRaw.length < QUESTIONS_MIN ||
    questionsRaw.length > QUESTIONS_MAX
  ) {
    issues.push(
      issue(
        ['questions'],
        `请至少添加 ${QUESTIONS_MIN} 道题目，最多 ${QUESTIONS_MAX} 道`,
      ),
    );
  } else {
    questionsRaw.forEach((item, qIndex) => {
      const qLabel = `第 ${qIndex + 1} 题`;
      if (typeof item !== 'object' || item === null) {
        issues.push(issue(['questions', qIndex], `${qLabel}格式不正确`));
        return;
      }
      const q = item as Record<string, unknown>;

      const qTitle = typeof q.title === 'string' ? normalizeSingleLine(q.title) : '';
      if (!qTitle) {
        issues.push(issue(['questions', qIndex, 'title'], `${qLabel}的题目不能为空`));
      } else if (charLength(qTitle) > QUESTION_TITLE_MAX) {
        issues.push(
          issue(['questions', qIndex, 'title'], `${qLabel}的题目不能超过 ${QUESTION_TITLE_MAX} 字`),
        );
      }

      const typeRaw = typeof q.type === 'string' ? q.type.toLowerCase() : '';
      let type: NormalizedQuestion['type'] = 'SINGLE';
      if (typeRaw === 'single') type = 'SINGLE';
      else if (typeRaw === 'multiple') type = 'MULTIPLE';
      else issues.push(issue(['questions', qIndex, 'type'], `${qLabel}的题型不合法`));

      const required = typeof q.required === 'boolean' ? q.required : true;

      const optionsRaw = q.options;
      const options: string[] = [];
      if (!Array.isArray(optionsRaw)) {
        issues.push(issue(['questions', qIndex, 'options'], `${qLabel}至少需要 2 个选项`));
      } else {
        if (optionsRaw.length < OPTIONS_MIN) {
          issues.push(issue(['questions', qIndex, 'options'], `${qLabel}至少需要 2 个选项`));
        }
        if (optionsRaw.length > OPTIONS_MAX) {
          issues.push(
            issue(['questions', qIndex, 'options'], `${qLabel}最多 ${OPTIONS_MAX} 个选项`),
          );
        }
        const seen = new Set<string>();
        optionsRaw.forEach((opt, oIndex) => {
          const label = typeof opt === 'string' ? normalizeSingleLine(opt) : '';
          const oLabel = `${qLabel}的第 ${oIndex + 1} 个选项`;
          if (!label) {
            issues.push(issue(['questions', qIndex, 'options', oIndex], `${oLabel}不能为空`));
            return;
          }
          if (charLength(label) > OPTION_LABEL_MAX) {
            issues.push(
              issue(
                ['questions', qIndex, 'options', oIndex],
                `${oLabel}不能超过 ${OPTION_LABEL_MAX} 字`,
              ),
            );
            return;
          }
          if (seen.has(optionDedupeKey(label))) {
            issues.push(issue(['questions', qIndex, 'options', oIndex], `${qLabel}的选项不能重复`));
            return;
          }
          seen.add(optionDedupeKey(label));
          options.push(label);
        });
      }

      questions.push({ title: qTitle, type, required, options });
    });
  }

  if (issues.length > 0) return { ok: false, issues };

  return {
    ok: true,
    data: {
      title: titleRaw,
      description,
      isAnonymous,
      allowMultipleSubmissions,
      resultsVisibility,
      closesAt,
      questions,
    },
  };
}

/** 提交作答的请求体结构校验（业务校验在 submission-service） */
export const submitPayloadSchema = z.object({
  idempotencyKey: z
    .string()
    .min(8, '幂等键格式不正确')
    .max(64, '幂等键格式不正确'),
  answers: z
    .array(
      z.object({
        questionId: z.string().uuid('题目 ID 格式不正确'),
        optionIds: z.array(z.string().uuid('选项 ID 格式不正确')).max(OPTIONS_MAX),
      }),
    )
    .max(QUESTIONS_MAX),
});

export type SubmitPayload = z.infer<typeof submitPayloadSchema>;

/** 事件上报（架构 5.12、14.2） */
export const eventPayloadSchema = z.object({
  name: z.enum(EVENT_NAMES),
  pollId: z.string().uuid().optional(),
  props: z.record(z.unknown()).optional(),
});

export type EventPayload = z.infer<typeof eventPayloadSchema>;

/** 管理接口 PATCH：P0 只允许提前截止 */
export const manageActionSchema = z.object({
  action: z.literal('close'),
});

/** zod 错误 → 接口 fields */
export function zodIssuesToFields(error: z.ZodError): ApiErrorField[] {
  return error.issues.map((item) => ({
    path: item.path.join('.'),
    code: item.code.toUpperCase(),
    message: item.message,
  }));
}

/** 事件 props 白名单裁剪（只保留允许的键） */
export function sanitizeEventProps(
  name: EventName,
  props: Record<string, unknown> | undefined,
): Record<string, unknown> {
  if (!props) return {};
  const allowed = EVENT_PROP_WHITELIST[name];
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(props)) {
    if (!allowed.includes(key)) continue;
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      result[key] = typeof value === 'string' ? value.slice(0, 64) : value;
    }
  }
  return result;
}
