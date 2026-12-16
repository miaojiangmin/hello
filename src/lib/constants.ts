/**
 * 前后端共用常量与文案（架构 14.1）。
 * 组件、zod schema、服务层都从这里取限制值，避免前后端规则漂移。
 */

export const TITLE_MAX = 100;
export const DESC_MAX = 500;
export const QUESTIONS_MIN = 1;
export const QUESTIONS_MAX = 10;
export const QUESTION_TITLE_MAX = 200;
export const OPTIONS_MIN = 2;
export const OPTIONS_MAX = 10;
export const OPTION_LABEL_MAX = 80;

export const SLUG_LENGTH = 10;
/** slug 对外格式：10 位 Base62 */
export const SLUG_PATTERN = /^[0-9A-Za-z]{10}$/;
export const ADMIN_TOKEN_BYTES = 32;
export const MAX_BODY_BYTES_DEFAULT = 32 * 1024;

export const DONE_COOKIE_TTL_SECONDS = 180 * 24 * 60 * 60; // 180 天
export const DEVICE_COOKIE_TTL_SECONDS = 365 * 24 * 60 * 60; // 365 天

export const APP_VERSION = '0.1.0';
export const APP_NAME = process.env.NEXT_PUBLIC_APP_NAME || '投票';

export const RESULT_VISIBILITY_VALUES = ['OWNER_ONLY', 'AFTER_SUBMIT', 'ALWAYS'] as const;
export type ResultVisibility = (typeof RESULT_VISIBILITY_VALUES)[number];

export const QUESTION_TYPE_VALUES = ['SINGLE', 'MULTIPLE'] as const;
export type QuestionTypeValue = (typeof QUESTION_TYPE_VALUES)[number];

export const RESULT_VISIBILITY_LABELS: Record<ResultVisibility, string> = {
  OWNER_ONLY: '仅组织者可见',
  AFTER_SUBMIT: '提交后可见',
  ALWAYS: '始终公开',
};

export const QUESTION_TYPE_LABELS: Record<QuestionTypeValue, string> = {
  SINGLE: '单选',
  MULTIPLE: '多选',
};

/** 漏斗事件字典（架构 14.2） */
export const EVENT_NAMES = [
  'create_started',
  'poll_published',
  'poll_viewed',
  'submit_succeeded',
  'results_viewed',
] as const;
export type EventName = (typeof EVENT_NAMES)[number];

export const EVENT_PROP_WHITELIST: Record<EventName, readonly string[]> = {
  create_started: ['source'],
  poll_published: ['questionCount', 'visibility', 'hasDeadline'],
  poll_viewed: ['status', 'source'],
  submit_succeeded: ['questionCount', 'replayed'],
  results_viewed: ['viewer'],
};

/** 状态文案（产品 4.3-⑤） */
export const STATUS_COPY = {
  closed: '该投票已截止，感谢关注',
  deleted: '该投票已被发起人删除',
  invalid: '链接不存在或已失效，请向发起人确认',
  forbidden: '管理链接无效或已过期',
  alreadySubmitted: '你已提交过该投票，感谢参与',
  rateLimited: '操作过于频繁，请稍后再试',
  network: '提交失败，请检查网络后重试',
} as const;

export const DEVICE_ID_HEADER = 'x-device-id';

/** 管理页 token 在 sessionStorage 的键 */
export const manageStorageKey = (id: string) => `manage_${id}`;
/** 提交幂等键在 sessionStorage 的键 */
export const idempotencyStorageKey = (slug: string) => `vs_idem_${slug}`;
/** 草稿在 sessionStorage 的键 */
export const DRAFT_STORAGE_KEY = 'vs_draft';

/** done Cookie 名：slug 仅含 Base62，可直接作为 cookie 名片段 */
export const doneCookieName = (slug: string) => `vs_done_${slug}`;
export const DEVICE_COOKIE_NAME = 'vs_did';
