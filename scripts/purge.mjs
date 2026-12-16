#!/usr/bin/env node
/**
 * 清理任务（架构 10.3）：软删除投票物理删除、PII 抹除、事件过期清理。
 * 由宿主 cron 每小时执行一次：docker compose run --rm app node scripts/purge.mjs
 * 或本地：pnpm purge
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

function loadEnvFile(file) {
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
    // 无 .env 时使用容器注入的环境变量
  }
}

loadEnvFile(path.join(process.cwd(), '.env'));

const PII_DAYS = Number(process.env.RETENTION_PII_DAYS ?? 30);
const EVENT_DAYS = Number(process.env.RETENTION_EVENT_DAYS ?? 90);
const DELETED_POLL_DAYS = Number(process.env.RETENTION_DELETED_POLL_DAYS ?? 30);
const BATCH = 5000;

const prisma = new PrismaClient();

function daysAgo(days) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

async function purgeDeletedPolls() {
  const threshold = daysAgo(DELETED_POLL_DAYS);
  const result = await prisma.poll.deleteMany({
    where: { status: 'DELETED', deletedAt: { lt: threshold } },
  });
  console.log(`[purge] 物理删除软删除投票：${result.count} 条（阈值 ${threshold.toISOString()}）`);
}

async function purgePii() {
  const threshold = daysAgo(PII_DAYS);
  const result = await prisma.submission.updateMany({
    where: { createdAt: { lt: threshold }, OR: [{ ipHash: { not: null } }, { uaHash: { not: null } }] },
    data: { ipHash: null, uaHash: null },
  });
  console.log(`[purge] 抹除提交 PII 哈希：${result.count} 条（阈值 ${threshold.toISOString()}）`);
}

async function purgeEvents() {
  const threshold = daysAgo(EVENT_DAYS);
  let total = 0;
  for (;;) {
    // 分批删除，避免长事务（架构 10.3）
    const batch = await prisma.event.findMany({
      where: { createdAt: { lt: threshold } },
      select: { id: true },
      take: BATCH,
    });
    if (batch.length === 0) break;
    const deleted = await prisma.event.deleteMany({
      where: { id: { in: batch.map((item) => item.id) } },
    });
    total += deleted.count;
    if (batch.length < BATCH) break;
  }
  console.log(`[purge] 清理过期事件：${total} 条（阈值 ${threshold.toISOString()}）`);
}

async function main() {
  await purgeDeletedPolls();
  await purgePii();
  await purgeEvents();
  console.log('[purge] 完成');
}

main()
  .catch((error) => {
    console.error('[purge] 失败', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
