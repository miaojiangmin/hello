import type { ManageResponse } from '@/lib/types';
import { apiErrors } from '@/server/http/errors';
import { emptyOk, jsonOk, withApi } from '@/server/http/respond';
import { assertSameOrigin, readBearerToken, readJsonBody } from '@/server/request';
import {
  closePoll,
  getManagePoll,
  resolveStatus,
  softDeletePoll,
} from '@/server/services/poll-service';
import { buildManageResponse } from '@/server/services/result-service';
import { manageActionSchema, zodIssuesToFields } from '@/server/validation/schemas';

export const dynamic = 'force-dynamic';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requireToken(request: Request): string {
  const token = readBearerToken(request);
  if (!token) throw apiErrors.tokenMissing();
  return token;
}

function requirePollId(id: string): string {
  // 格式非法与 token 错误返回同一结果，避免探测
  if (!UUID_PATTERN.test(id)) throw apiErrors.tokenInvalid();
  return id;
}

/** GET /api/manage/{id} —— 管理详情（架构 5.9） */
export const GET = withApi<{ id: string }>(async (request, { params, requestId }) => {
  const { id } = await params;
  const token = requireToken(request);
  const poll = await getManagePoll(requirePollId(id), token);

  const payload: ManageResponse = await buildManageResponse(poll, token);
  return jsonOk(payload, { requestId });
});

/** PATCH /api/manage/{id} —— 提前截止（P0 唯一可变更操作，架构 5.10） */
export const PATCH = withApi<{ id: string }>(async (request, { params, requestId }) => {
  assertSameOrigin(request);
  const { id } = await params;
  const token = requireToken(request);
  const poll = await getManagePoll(requirePollId(id), token);

  const body = await readJsonBody(request);
  const parsed = manageActionSchema.safeParse(body);
  if (!parsed.success) {
    throw apiErrors.validationFailed('操作不被支持', zodIssuesToFields(parsed.error));
  }

  const closed = await closePoll(poll.id);
  return jsonOk(
    {
      poll: {
        id: closed.id,
        status: resolveStatus(closed),
        closedAt: closed.closedAt?.toISOString() ?? null,
      },
    },
    { requestId },
  );
});

/** DELETE /api/manage/{id} —— 软删除（幂等，架构 5.11） */
export const DELETE = withApi<{ id: string }>(async (request, { params, requestId }) => {
  assertSameOrigin(request);
  const { id } = await params;
  const token = requireToken(request);
  const poll = await getManagePoll(requirePollId(id), token);

  await softDeletePoll(poll.id);
  return emptyOk({ status: 204, requestId });
});
