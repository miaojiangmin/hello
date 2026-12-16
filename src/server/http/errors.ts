/** 统一错误结构与错误码（架构 5.3） */

export type ApiErrorCode =
  | 'INVALID_JSON'
  | 'INVALID_ORIGIN'
  | 'TOKEN_MISSING'
  | 'TOKEN_INVALID'
  | 'RESULTS_FORBIDDEN'
  | 'POLL_NOT_FOUND'
  | 'METHOD_NOT_ALLOWED'
  | 'POLL_CLOSED'
  | 'ALREADY_SUBMITTED'
  | 'POLL_DELETED'
  | 'PAYLOAD_TOO_LARGE'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'VALIDATION_FAILED'
  | 'RATE_LIMITED'
  | 'INTERNAL';

export interface ApiErrorField {
  path: string;
  code: string;
  message?: string;
  questionId?: string;
}

export interface ApiErrorInit {
  fields?: ApiErrorField[];
  headers?: Record<string, string>;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly fields?: ApiErrorField[];
  readonly headers?: Record<string, string>;

  constructor(status: number, code: ApiErrorCode, message: string, init: ApiErrorInit = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = init.fields;
    this.headers = init.headers;
  }
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

export const apiErrors = {
  invalidJson: () => new ApiError(400, 'INVALID_JSON', '请求内容不是合法的 JSON'),
  invalidOrigin: () => new ApiError(403, 'INVALID_ORIGIN', '请求来源不合法，请从本站页面操作'),
  tokenMissing: () => new ApiError(401, 'TOKEN_MISSING', '缺少管理凭证，请使用创建时保存的管理链接'),
  tokenInvalid: () => new ApiError(401, 'TOKEN_INVALID', '管理链接无效或已过期'),
  resultsForbidden: () =>
    new ApiError(403, 'RESULTS_FORBIDDEN', '结果暂不可见，请完成提交后再查看'),
  pollNotFound: () => new ApiError(404, 'POLL_NOT_FOUND', '链接不存在或已失效，请向发起人确认'),
  methodNotAllowed: () => new ApiError(405, 'METHOD_NOT_ALLOWED', '请求方法不被支持'),
  pollClosed: () => new ApiError(409, 'POLL_CLOSED', '该投票已截止，感谢关注'),
  alreadySubmitted: () => new ApiError(409, 'ALREADY_SUBMITTED', '你已提交过该投票，感谢参与'),
  pollDeleted: () => new ApiError(410, 'POLL_DELETED', '该投票已被发起人删除'),
  payloadTooLarge: (maxBytes: number) =>
    new ApiError(413, 'PAYLOAD_TOO_LARGE', `请求内容过大（上限 ${maxBytes} 字节）`),
  unsupportedMediaType: () =>
    new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', '请求内容类型必须是 application/json'),
  validationFailed: (message: string, fields: ApiErrorField[]) =>
    new ApiError(422, 'VALIDATION_FAILED', message, { fields }),
  rateLimited: (retryAfterSeconds: number) =>
    new ApiError(429, 'RATE_LIMITED', '操作过于频繁，请稍后再试', {
      headers: { 'Retry-After': String(Math.max(retryAfterSeconds, 1)) },
    }),
  internal: () => new ApiError(500, 'INTERNAL', '服务暂时不可用，请稍后重试'),
};
