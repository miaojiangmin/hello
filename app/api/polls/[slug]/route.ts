import type { PublicPollResponse } from '@/lib/types';
import { apiErrors } from '@/server/http/errors';
import { jsonOk, withApi } from '@/server/http/respond';
import { getPublicPoll, toPublicPoll } from '@/server/services/poll-service';
import { hasValidSubmission } from '@/server/services/submission-service';
import { isValidSlug } from '@/server/validation/schemas';
import { readSubmittedSubmissionId } from '@/server/viewer';

export const dynamic = 'force-dynamic';

/** GET /api/polls/{slug} —— 填写页公开数据（架构 5.6） */
export const GET = withApi<{ slug: string }>(async (_request, { params, requestId }) => {
  const { slug } = await params;
  if (!isValidSlug(slug)) throw apiErrors.pollNotFound();

  const poll = await getPublicPoll(slug);
  const submittedId = await readSubmittedSubmissionId(slug);
  const hasSubmitted = await hasValidSubmission(poll.id, submittedId);

  const payload: PublicPollResponse = {
    poll: toPublicPoll(poll),
    viewer: {
      hasSubmitted,
      canViewResults:
        poll.resultsVisibility === 'ALWAYS' ||
        (poll.resultsVisibility === 'AFTER_SUBMIT' && hasSubmitted),
    },
  };

  return jsonOk(payload, { requestId });
});
