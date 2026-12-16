#!/usr/bin/env node
/**
 * 计数校准（架构 10.3）：修正 polls.submission_count 漂移。
 * 建议每周执行一次：pnpm calibrate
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
    // 忽略
  }
}

loadEnvFile(path.join(process.cwd(), '.env'));

const prisma = new PrismaClient();

async function main() {
  const updated = await prisma.$executeRawUnsafe(`
    UPDATE polls p
    SET submission_count = sub.cnt
    FROM (
      SELECT p2.id AS poll_id, COUNT(s.id)::int AS cnt
      FROM polls p2
      LEFT JOIN submissions s ON s.poll_id = p2.id
      GROUP BY p2.id
    ) AS sub
    WHERE sub.poll_id = p.id AND p.submission_count <> sub.cnt
  `);
  console.log(`[calibrate] 已校准 ${updated} 个投票的 submission_count`);
}

main()
  .catch((error) => {
    console.error('[calibrate] 失败', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
