import type { CreatePollResponse } from '@/lib/types';
import { apiErrors } from '@/server/http/errors';
import { jsonOk, withApi } from '@/server/http/respond';
import { assertSameOrigin, getClientIp, readJsonBody } from '@/server/request';
import { consumeRateLimit } from '@/server/rate-limit';
import { recordEvent } from '@/server/services/event-service';
import { createPoll, resolveStatus } from '@/server/services/poll-service';
import { manageUrlFor, shareUrlFor } from '@/server/config';
import { sha256WithSalt } from '@/server/tokens';
import { validateCreatePoll } from '@/server/validation/schemas';

/** POST /api/polls —— 创建并发布（架构 5.5） */
export const POST = withApi<Record<string, never>>(async (request, { requestId }) => {
  assertSameOrigin(request);

  const ipHash = sha256WithSalt('ip', getClientIp(request));
  const limit = consumeRateLimit('create', ipHash);
  if (!limit.allowed) throw apiErrors.rateLimited(limit.retryAfterSeconds);

  const body = await readJsonBody(request);
  const parsed = validateCreatePoll(body);
  if (!parsed.ok) {
    throw apiErrors.validationFailed(
      '创建内容校验失败',
      parsed.issues.map((item) => ({
        path: item.path.join('.'),
        code: 'INVALID',
        message: item.message,
      })),
    );
  }

  const { poll, manageToken } = await createPoll(parsed.data);

  await recordEvent('poll_published', poll.id, {
    questionCount: poll.questions.length,
    visibility: poll.resultsVisibility,
    hasDeadline: Boolean(poll.closesAt),
  });

  const payload: CreatePollResponse = {
    poll: {
      id: poll.id,
      slug: poll.slug,
      title: poll.title,
      status: resolveStatus(poll),
      closesAt: poll.closesAt?.toISOString() ?? null,
      shareUrl: shareUrlFor(poll.slug),
      manageUrl: manageUrlFor(poll.id, manageToken),
    },
    manageToken,
  };

  return jsonOk(payload, { status: 201, requestId });
});
