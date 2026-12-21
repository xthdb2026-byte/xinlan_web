import { Response } from 'express';
import type { ZodError } from 'zod';

export function success<T>(res: Response, data: T, status = 200) {
  return res.status(status).json({ code: 'OK', data });
}

export function paginate<T>(
  res: Response,
  items: T[],
  total: number,
  page: number,
  pageSize: number,
) {
  return res.status(200).json({
    code: 'OK',
    data: {
      items,
      pagination: {
        total,
        page,
        pageSize,
        totalPages: Math.ceil(total / pageSize),
      },
    },
  });
}

export function fail(res: Response, message: string, status = 400, code = 'ERROR', extra?: Record<string, unknown>) {
  const body: Record<string, unknown> = { code, message, ...extra };
  // 422 一律保证 details.errors 形态稳定（含非 Zod 的业务校验分支）
  if (status === 422 && code === 'VALIDATION_ERROR' && body.details === undefined) {
    body.details = { errors: [message] };
  }
  return res.status(status).json(body);
}

/**
 * Zod 校验失败统一响应：422 VALIDATION_ERROR + details.errors（字符串数组）。
 * 所有路由的 catch / safeParse 分支都必须走这里，避免出现顶层 errors 或缺失 details 的形态。
 */
export function failZod(res: Response, err: ZodError, message?: string) {
  return fail(
    res,
    message ?? err.errors[0]?.message ?? '参数校验失败',
    422,
    'VALIDATION_ERROR',
    { details: { errors: err.errors.map((item) => item.message) } },
  );
}
