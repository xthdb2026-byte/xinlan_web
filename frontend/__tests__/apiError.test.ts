import { normalizeApiError, formatApiError } from '@/lib/apiError';

function apiError(message: string, status?: number, code?: string, details?: Record<string, unknown>) {
  return Object.assign(new Error(message), { status, code, details });
}

describe('normalizeApiError - 后端错误语义', () => {
  it('422 / VALIDATION_ERROR 优先展示字段级错误且不可直接重试', () => {
    const result = normalizeApiError(
      apiError('参数校验失败', 422, 'VALIDATION_ERROR', { errors: ['标题不能为空', 'Slug 格式不正确'] }),
    );
    expect(result.title).toBe('提交内容不符合要求');
    expect(result.message).toContain('标题不能为空');
    expect(result.fieldErrors).toHaveLength(2);
    expect(result.retryable).toBe(false);
  });

  it('400 / INVALID_JSON 提示刷新重填并允许重试', () => {
    const result = normalizeApiError(apiError('Unexpected token < in JSON', 400, 'INVALID_JSON'));
    expect(result.title).toBe('请求数据格式错误');
    expect(result.retryable).toBe(true);
  });

  it('413 / PAYLOAD_TOO_LARGE 提示内容过大且不建议原样重试', () => {
    const result = normalizeApiError(apiError('request entity too large', 413, 'PAYLOAD_TOO_LARGE'));
    expect(result.title).toBe('提交内容过大');
    expect(result.retryable).toBe(false);
  });

  it('401 标记需要重新登录', () => {
    const result = normalizeApiError(apiError('未登录', 401, 'UNAUTHORIZED'));
    expect(result.shouldRelogin).toBe(true);
    expect(result.retryable).toBe(false);
  });

  it('403 提示无权限', () => {
    const result = normalizeApiError(apiError('仅管理员可操作', 403, 'FORBIDDEN'));
    expect(result.title).toBe('没有操作权限');
    expect(result.message).toContain('仅管理员');
  });

  it('网络错误（无 status）可重试', () => {
    const result = normalizeApiError(new Error('Failed to fetch'));
    expect(result.title).toBe('网络请求失败');
    expect(result.retryable).toBe(true);
  });

  it('429 带出重试等待时间', () => {
    const result = normalizeApiError(apiError('请求过于频繁', 429, 'RATE_LIMIT_EXCEEDED', { retryAfterSeconds: 30 }));
    expect(result.title).toBe('请求过于频繁');
    expect(result.message).toContain('30');
  });

  it('5xx 可重试', () => {
    const result = normalizeApiError(apiError('Internal Server Error', 500));
    expect(result.title).toBe('服务暂时不可用');
    expect(result.retryable).toBe(true);
  });

  it('formatApiError 输出"标题：正文"', () => {
    expect(formatApiError(apiError('未登录', 401), '操作失败')).toContain('登录状态已失效');
  });
});
