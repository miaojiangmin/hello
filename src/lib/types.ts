/** 前后端共享的接口契约类型（与架构 5.5–5.11 一一对应） */

import type { QuestionTypeValue, ResultVisibility } from './constants';

/** 有效状态：DELETED 直接返回 410，不出现在正常响应里 */
export type EffectiveStatus = 'active' | 'closed' | 'deleted';

export interface PublicOption {
  id: string;
  position: number;
  label: string;
}

export interface PublicQuestion {
  id: string;
  position: number;
  title: string;
  type: QuestionTypeValue;
  required: boolean;
  options: PublicOption[];
}

export interface PublicPoll {
  slug: string;
  title: string;
  description: string | null;
  status: EffectiveStatus;
  isAnonymous: boolean;
  resultsVisibility: ResultVisibility;
  closesAt: string | null;
  closedAt?: string | null;
  createdAt: string;
  questions: PublicQuestion[];
}

export interface ViewerState {
  hasSubmitted: boolean;
  canViewResults: boolean;
}

export interface PublicPollResponse {
  poll: PublicPoll;
  viewer: ViewerState;
}

export interface CreatePollResponse {
  poll: {
    id: string;
    slug: string;
    title: string;
    status: EffectiveStatus;
    closesAt: string | null;
    shareUrl: string;
    manageUrl: string;
  };
  manageToken: string;
}

export interface SubmitResponse {
  submissionId: string;
  accepted: boolean;
  resultsAvailable: boolean;
}

export interface ResultOption {
  id: string;
  label: string;
  votes: number;
  share: number;
}

export interface ResultQuestion {
  id: string;
  position: number;
  title: string;
  type: QuestionTypeValue;
  answered: number;
  totalSelections: number;
  options: ResultOption[];
}

export interface ResultsTotals {
  submissions: number;
  lastSubmissionAt: string | null;
}

export interface ResultsResponse {
  poll: {
    slug: string;
    title: string;
    status: EffectiveStatus;
    closesAt: string | null;
    closedAt: string | null;
    resultsVisibility: ResultVisibility;
  };
  summary: ResultsTotals;
  questions: ResultQuestion[];
}

export interface ManagePoll {
  id: string;
  slug: string;
  title: string;
  description: string | null;
  status: EffectiveStatus;
  isAnonymous: boolean;
  allowMultipleSubmissions: boolean;
  resultsVisibility: ResultVisibility;
  closesAt: string | null;
  closedAt: string | null;
  createdAt: string;
  submissionCount: number;
  shareUrl: string;
  manageUrl: string;
}

export interface ManageResponse {
  poll: ManagePoll;
  summary: ResultsTotals;
  questions: ResultQuestion[];
}

export interface ApiErrorField {
  path: string;
  code: string;
  questionId?: string;
  message?: string;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    fields?: ApiErrorField[];
    requestId: string;
  };
}
