import { jsonOk, withApi } from '@/server/http/respond';
import { assertSameOrigin, getClientIp, readJsonBody } from '@/server/request';
import { consumeRateLimit } from '@/server/rate-limit';
import { recordEvent } from '@/server/services/event-service';
import { sha256WithSalt } from '@/server/tokens';
import { eventPayloadSchema } from '@/server/validation/schemas';

export const dynamic = 'force-dynamic';

/**
 * POST /api/events —— 漏斗事件上报（架构 5.12）。
 * 任何失败都返回 204，绝不阻塞业务流程。
 */
export const POST = withApi<Record<string, never>>(async (request, { requestId }) => {
  try {
    assertSameOrigin(request);
    const ipHash = sha256WithSalt('ip', getClientIp(request));
    const limit = consumeRateLimit('events', ipHash);
    if (!limit.allowed) return jsonOk({ ok: true }, { status: 204, requestId });

    const body = await readJsonBody(request);
    const parsed = eventPayloadSchema.safeParse(body);
    if (!parsed.success) return jsonOk({ ok: true }, { status: 204, requestId });

    await recordEvent(parsed.data.name, parsed.data.pollId ?? null, parsed.data.props);
  } catch {
    // 静默：埋点失败不影响业务
  }
  return jsonOk({ ok: true }, { status: 204, requestId });
});
