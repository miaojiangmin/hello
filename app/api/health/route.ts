import { NextResponse } from 'next/server';
import { APP_VERSION } from '@/lib/constants';
import { prisma } from '@/server/db';

export const dynamic = 'force-dynamic';

/** 健康检查（架构 5.13）：不鉴权、不含敏感信息 */
export async function GET(): Promise<NextResponse> {
  const startedAt = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return NextResponse.json(
      {
        status: 'ok',
        version: APP_VERSION,
        db: 'ok',
        uptime: Math.round(process.uptime()),
        latencyMs: Date.now() - startedAt,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch {
    return NextResponse.json(
      { status: 'degraded', version: APP_VERSION, db: 'down' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
