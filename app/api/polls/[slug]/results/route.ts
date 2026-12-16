import { apiErrors } from '@/server/http/errors';
import { jsonOk, withApi } from '@/server/http/respond';
import { consumeRateLimit } from '@/server/rate-limit';
import { readBearerToken, getClientIp } from '@/server/request';
import { recordEvent } from '@/server/services/event-service';
import { findPollBySlug, verifyManageToken } from '@/server/services/poll-service';
import {
  assertCanViewResults,
  buildResultsResponse,
  resolveResultsViewer,
  type ResultsViewer,
} from '@/server/services/result-service';
import { hasValidSubmission } from '@/server/services/submission-service';
import { sha256WithSalt } from '@/server/tokens';
import { isValidSlug } from '@/server/validation/schemas';
import { readSubmittedSubmissionId } from '@/server/viewer';

export const dynamic = 'force-dynamic';

/** GET /api/polls/{slug}/results —— 结果（三级可见性，架构 5.8） */
export const GET = withApi<{ slug: string }>(async (request, { params, requestId }) => {
  const { slug } = await params;
  if (!isValidSlug(slug)) throw apiErrors.pollNotFound();

  const poll = await findPollBySlug(slug);
  if (!poll) throw apiErrors.pollNotFound();
  if (poll.status === 'DELETED') throw apiErrors.pollDeleted();

  // 结果接口只读，仍做宽松限频，避免被当成统计刷取接口
  const ipHash = sha256WithSalt('ip', getClientIp(request));
  const limit = consumeRateLimit('events', ipHash);
  if (!limit.allowed) throw apiErrors.rateLimited(limit.retryAfterSeconds);

  const token = readBearerToken(request);
  let viewer: ResultsViewer | null =
    token && (await verifyManageToken(poll.id, token)) ? 'owner' : null;

  if (!viewer) {
    const submittedId = await readSubmittedSubmissionId(slug);
    const submitted = await hasValidSubmission(poll.id, submittedId);
    viewer = resolveResultsViewer(poll, submitted);
  }

  const confirmedViewer = assertCanViewResults(viewer);

  const data = await buildResultsResponse(poll);
  await recordEvent('results_viewed', poll.id, { viewer: confirmedViewer });

  return jsonOk(data, { requestId });
});
