/**
 * 环境变量读取与校验（架构 7.4）。
 * 采用惰性解析：构建期（next build）不会因为缺少运行期变量而失败，
 * 但首次真正访问配置或调用 assertServerConfig 时会立即报出缺失项，
 * 避免生产环境"带病启动"。
 */

import { z } from 'zod';
import { MAX_BODY_BYTES_DEFAULT } from '@/lib/constants';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  PUBLIC_BASE_URL: z.string().default('http://localhost:3000'),
  DATABASE_URL: z.string().min(1),
  APP_SECRET: z.string().min(16, 'APP_SECRET 至少 16 个字符（生产建议 32 字节随机值）'),
  HASH_SALT: z.string().min(8, 'HASH_SALT 至少 8 个字符'),
  TRUST_PROXY: z
    .string()
    .optional()
    .transform((v) => v === 'true' || v === '1'),
  RATE_LIMIT_CREATE_PER_HOUR: z.coerce.number().int().positive().default(20),
  RATE_LIMIT_SUBMIT_PER_MIN: z.coerce.number().int().positive().default(10),
  RATE_LIMIT_SUBMIT_PER_DAY: z.coerce.number().int().positive().default(50),
  RATE_LIMIT_EVENTS_PER_MIN: z.coerce.number().int().positive().default(30),
  MAX_BODY_BYTES: z.coerce.number().int().positive().default(MAX_BODY_BYTES_DEFAULT),
  RETENTION_PII_DAYS: z.coerce.number().int().positive().default(30),
  RETENTION_EVENT_DAYS: z.coerce.number().int().positive().default(90),
  RETENTION_DELETED_POLL_DAYS: z.coerce.number().int().positive().default(30),
  SENTRY_DSN: z.string().optional().default(''),
  SENTRY_TRACES_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(0.1),
  LOG_LEVEL: z.string().default('info'),
});

export type AppConfig = z.infer<typeof envSchema>;

let cached: AppConfig | null = null;

function buildConfig(): AppConfig {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`环境变量校验失败，缺少或非法：\n${detail}\n请对照 .env.example 补齐。`);
  }
  return parsed.data;
}

/** 获取配置（首次调用时校验并缓存） */
export function getConfig(): AppConfig {
  if (!cached) cached = buildConfig();
  return cached;
}

/** 启动自检：在 instrumentation 中调用，缺配置直接失败 */
export function assertServerConfig(): void {
  void getConfig();
}

/** 对外基地址（去掉结尾斜杠） */
export function publicBaseUrl(): string {
  return getConfig().PUBLIC_BASE_URL.replace(/\/+$/, '');
}

export function shareUrlFor(slug: string): string {
  return `${publicBaseUrl()}/v/${slug}`;
}

export function manageUrlFor(id: string, token: string): string {
  return `${publicBaseUrl()}/manage/${id}#t=${token}`;
}

/** 测试与本地脚本可重置缓存 */
export function resetConfigCache(): void {
  cached = null;
}
