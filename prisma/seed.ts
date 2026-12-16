/**
 * 本地示例数据（仅开发环境使用）。
 * 运行：pnpm db:seed
 * 说明：为避免依赖 Next 运行时，这里直接使用 PrismaClient + node:crypto，
 * 规则与 src/server/tokens.ts 保持一致（HMAC-SHA256(APP_SECRET, "admin:"+token)）。
 */

import { readFileSync } from 'node:fs';
import { createHmac, randomBytes } from 'node:crypto';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

// 轻量加载 .env（不覆盖已有环境变量）
function loadEnvFile(file: string): void {
  try {
    const content = readFileSync(file, 'utf8');
    for (const line of content.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const index = trimmed.indexOf('=');
      if (index <= 0) continue;
      const key = trimmed.slice(0, index).trim();
      const value = trimmed.slice(index + 1).trim();
      if (process.env[key] === undefined) process.env[key] = value;
    }
  } catch {
    // 没有 .env 时忽略
  }
}

loadEnvFile(path.join(process.cwd(), '.env'));

const APP_SECRET: string | undefined = process.env.APP_SECRET;
if (!APP_SECRET) {
  throw new Error('缺少 APP_SECRET，请先复制 .env.example 为 .env 并填写');
}
const SECRET: string = APP_SECRET;
const BASE_URL = (process.env.PUBLIC_BASE_URL ?? 'http://localhost:3000').replace(/\/+$/, '');

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

function generateSlug(length = 10): string {
  let result = '';
  while (result.length < length) {
    const bytes = randomBytes(length);
    for (const byte of bytes) {
      if (byte >= BASE62.length * 4) continue;
      result += BASE62[byte % BASE62.length];
      if (result.length === length) break;
    }
  }
  return result;
}

const prisma = new PrismaClient();

async function main(): Promise<void> {
  const token = randomBytes(32).toString('base64url');
  const adminTokenHash = createHmac('sha256', SECRET).update(`admin:${token}`).digest('hex');
  const closesAt = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);

  const poll = await prisma.poll.create({
    data: {
      slug: generateSlug(),
      adminTokenHash,
      title: '示例：周五团建去哪吃？',
      description: '本周五晚上，人均 100 内。这是一条本地示例数据。',
      isAnonymous: true,
      allowMultiple: false,
      resultsVisibility: 'AFTER_SUBMIT',
      closesAt,
      questions: {
        create: [
          {
            position: 0,
            title: '去哪吃？',
            type: 'SINGLE',
            required: true,
            options: {
              create: [
                { position: 0, label: '烧烤' },
                { position: 1, label: '火锅' },
                { position: 2, label: '日料' },
                { position: 3, label: '家常菜' },
              ],
            },
          },
          {
            position: 1,
            title: '可参加的时间（可多选）',
            type: 'MULTIPLE',
            required: true,
            options: {
              create: [
                { position: 0, label: '周五 18:30' },
                { position: 1, label: '周五 19:00' },
                { position: 2, label: '周六 12:00' },
              ],
            },
          },
        ],
      },
    },
  });

  console.log('已创建示例投票：');
  console.log(`  分享链接：${BASE_URL}/v/${poll.slug}`);
  console.log(`  管理链接：${BASE_URL}/manage/${poll.id}#t=${token}`);
  console.log('  （管理链接只显示这一次，请保存）');
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
