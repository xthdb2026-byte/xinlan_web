// 统一解析后端错误语义（422 VALIDATION_ERROR / 400 INVALID_JSON / 413 PAYLOAD_TOO_LARGE / 401 / 403），
// 供后台列表、表单与上传复用，避免各处只展示一句通用「操作失败」。

export interface ApiErrorLike extends Error {
  code?: string;
  status?: number;
  details?: Record<string, unknown>;
  url?: string;
}

export interface NormalizedApiError {
  /** 简短标题，用于错误块首行 */
  title: string;
  /** 具体原因/建议，用于正文 */
  message: string;
  /** 是否值得原样重试（网络抖动、5xx 等） */
  retryable: boolean;
  /** 登录态失效，需要重新登录 */
  shouldRelogin: boolean;
  status?: number;
  code?: string;
  /** 后端回传的字段级错误（VALIDATION_ERROR 的 details.errors） */
  fieldErrors: string[];
}

export function isApiError(err: unknown): err is ApiErrorLike {
  return err instanceof Error;
}

export function normalizeApiError(err: unknown, fallback = '操作失败，请稍后重试'): NormalizedApiError {
  const e = (isApiError(err) ? err : new Error(String(err))) as ApiErrorLike;
  const status = e.status;
  const code = e.code;
  const details = e.details ?? {};
  const fieldErrors = Array.isArray(details.errors)
    ? (details.errors as unknown[]).map((item) => String(item))
    : [];
  const backendMessage = typeof e.message === 'string' ? e.message.trim() : '';

  // 无 HTTP 状态：区分「真的网络不可达」与调用方抛出的业务错误（后者原样展示，不加标题）
  if (!status) {
    if (/failed to fetch|networkerror|network error|load failed|fetch failed/i.test(backendMessage)) {
      return {
        title: '网络请求失败',
        message: `${backendMessage || '无法连接服务器'}。请检查网络或后端服务后重试。`,
        retryable: true,
        shouldRelogin: false,
        fieldErrors,
      };
    }
    return {
      title: '',
      message: backendMessage || fallback,
      retryable: false,
      shouldRelogin: false,
      fieldErrors,
    };
  }

  if (code === 'VALIDATION_ERROR' || status === 422) {
    return {
      title: '提交内容不符合要求',
      message: fieldErrors.length > 0 ? fieldErrors.join('；') : backendMessage || '请检查表单中各字段后重试。',
      retryable: false,
      shouldRelogin: false,
      status,
      code,
      fieldErrors,
    };
  }

  if (code === 'INVALID_JSON' || (status === 400 && /JSON/i.test(backendMessage))) {
    return {
      title: '请求数据格式错误',
      message:
        backendMessage ||
        '提交的数据无法被服务端解析（例如内容不是合法 JSON）。请刷新页面重新填写后再试。',
      retryable: true,
      shouldRelogin: false,
      status,
      code,
      fieldErrors,
    };
  }

  if (code === 'PAYLOAD_TOO_LARGE' || status === 413) {
    return {
      title: '提交内容过大',
      message: backendMessage || '提交的数据或文件超过服务端限制，请压缩文件或拆分内容后重试。',
      retryable: false,
      shouldRelogin: false,
      status,
      code,
      fieldErrors,
    };
  }

  if (status === 401) {
    return {
      title: '登录状态已失效',
      message: backendMessage || '当前登录已过期，请重新登录后再操作。',
      retryable: false,
      shouldRelogin: true,
      status,
      code,
      fieldErrors,
    };
  }

  if (status === 403) {
    return {
      title: '没有操作权限',
      message: backendMessage || '当前账号无权执行该操作，请联系管理员。',
      retryable: false,
      shouldRelogin: false,
      status,
      code,
      fieldErrors,
    };
  }

  if (status === 404) {
    return {
      title: '内容不存在',
      message: backendMessage || '该记录可能已被删除，请刷新列表后重试。',
      retryable: true,
      shouldRelogin: false,
      status,
      code,
      fieldErrors,
    };
  }

  if (status === 429) {
    const retryAfter = typeof details.retryAfterSeconds === 'number' ? details.retryAfterSeconds : undefined;
    const base = backendMessage || '操作过于频繁';
    return {
      title: '请求过于频繁',
      message: retryAfter ? `${base}，请 ${retryAfter} 秒后再试。` : `${base}，请稍后再试。`,
      retryable: true,
      shouldRelogin: false,
      status,
      code,
      fieldErrors,
    };
  }

  if (status >= 500) {
    return {
      title: '服务暂时不可用',
      message: backendMessage || '服务端异常，请稍后重试；若持续出现请联系管理员。',
      retryable: true,
      shouldRelogin: false,
      status,
      code,
      fieldErrors,
    };
  }

  return {
    title: '操作失败',
    message: backendMessage || fallback,
    retryable: status >= 500,
    shouldRelogin: false,
    status,
    code,
    fieldErrors,
  };
}

/** 只要一行文案时使用（用于 toast/单行提示） */
export function formatApiError(err: unknown, fallback?: string): string {
  const normalized = normalizeApiError(err, fallback);
  return normalized.message === normalized.title
    ? normalized.title
    : `${normalized.title}：${normalized.message}`;
}
