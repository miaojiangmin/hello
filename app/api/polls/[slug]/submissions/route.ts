import { cookies } from 'next/headers';
import {
  DEVICE_COOKIE_NAME,
  DEVICE_COOKIE_TTL_SECONDS,
  DONE_COOKIE_TTL_SECONDS,
  doneCookieName,
} from '@/lib/constants';
import { isUuid } from '@/lib/device';
import type { SubmitResponse } from '@/lib/types';
import { apiErrors } from '@/server/http/errors';
import { jsonOk, withApi, type ResponseCookie } from '@/server/http/respond';
import {
  assertSameOrigin,
  getClientIp,
  readDeviceIdHeader,
  readJsonBody,
} from '@/server/request';
import { consumeRateLimit } from '@/server/rate-limit';
import { recordEvent } from '@/server/services/event-service';
import { submitAnswers } from '@/server/services/submission-service';
import { buildDoneCookieValue, sha256WithSalt } from '@/server/tokens';
import { isValidSlug, submitPayloadSchema, zodIssuesToFields } from '@/server/validation/schemas';

/** POST /api/polls/{slug}/submissions —— 提交作答（架构 5.7） */
export const POST = withApi<{ slug: string }>(async (request, { params, requestId }) => {
  assertSameOrigin(request);
  const { slug } = await params;
  if (!isValidSlug(slug)) throw apiErrors.pollNotFound();

  const ipHash = sha256WithSalt('ip', getClientIp(request));

  const minuteLimit = consumeRateLimit('submitMinute', ipHash);
  if (!minuteLimit.allowed) throw apiErrors.rateLimited(minuteLimit.retryAfterSeconds);
  const dayLimit = consumeRateLimit('submitDay', ipHash);
  if (!dayLimit.allowed) throw apiErrors.rateLimited(dayLimit.retryAfterSeconds);

  const body = await readJsonBody(request);
  const parsed = submitPayloadSchema.safeParse(body);
  if (!parsed.success) {
    throw apiErrors.validationFailed('提交内容校验失败', zodIssuesToFields(parsed.error));
  }

  // 设备标识：优先 X-Device-Id，其次 vs_did Cookie，最后服务端下发
  const store = await cookies();
  const headerDeviceId = readDeviceIdHeader(request);
  const cookieDeviceId = store.get(DEVICE_COOKIE_NAME)?.value;
  const resolvedDeviceId =
    headerDeviceId ?? (cookieDeviceId && isUuid(cookieDeviceId) ? cookieDeviceId : null);
  const deviceId = resolvedDeviceId ?? crypto.randomUUID();

  const uaHash = sha256WithSalt('ua', request.headers.get('user-agent') ?? 'unknown');

  const result = await submitAnswers(slug, parsed.data, { deviceId, ipHash, uaHash });

  await recordEvent('submit_succeeded', result.pollId, {
    questionCount: parsed.data.answers.length,
    replayed: result.replayed,
  });

  const responseCookies: ResponseCookie[] = [
    {
      name: doneCookieName(slug),
      // Path 设为 /：结果接口（/api/polls/{slug}/results）也要读到该 Cookie；
      // Cookie 名已按 slug 隔离，且内容为签名后的 submissionId，不含身份信息。
      value: buildDoneCookieValue(slug, result.submissionId),
      path: '/',
      maxAge: DONE_COOKIE_TTL_SECONDS,
    },
  ];
  if (!resolvedDeviceId) {
    responseCookies.push({
      name: DEVICE_COOKIE_NAME,
      value: deviceId,
      path: '/',
      maxAge: DEVICE_COOKIE_TTL_SECONDS,
    });
  }

  const payload: SubmitResponse = {
    submissionId: result.submissionId,
    accepted: true,
    resultsAvailable: result.resultsAvailable,
  };

  return jsonOk(payload, {
    status: result.replayed ? 200 : 201,
    requestId,
    cookies: responseCookies,
  });
});
