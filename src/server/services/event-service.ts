/**
 * 漏斗事件服务（架构 5.12、14.2）。
 * 事件写入失败不允许影响主流程：一律吞掉异常并记日志。
 */

import { Prisma } from '@prisma/client';
import type { EventName } from '@/lib/constants';
import { prisma } from '../db';
import { logger } from '../logger';
import { sanitizeEventProps } from '../validation/schemas';

export async function recordEvent(
  name: EventName,
  pollId: string | null,
  props?: Record<string, unknown>,
): Promise<void> {
  try {
    await prisma.event.create({
      data: {
        name,
        pollId: pollId ?? null,
        props: sanitizeEventProps(name, props) as Prisma.InputJsonValue,
      },
    });
  } catch (error) {
    logger.warn({ err: error, name }, 'record event failed');
  }
}
