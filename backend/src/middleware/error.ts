import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import multer from 'multer';
import logger from '../utils/logger';
import { MAX_DOCUMENT_UPLOAD_BYTES, formatMB } from '../config/limits';

export interface AppError extends Error {
  statusCode?: number;
  code?: string;
  details?: unknown;
}

const DEFAULT_CODES: Record<number, string> = {
  400: 'BAD_REQUEST',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  422: 'VALIDATION_ERROR',
};

/**
 * body-parser 错误类型 → 稳定响应。
 * 这些错误来自 express.json / express.urlencoded，必须先于状态码兜底判断，
 * 否则会出现"只有 400/413、没有业务 code"的情况。
 */
const BODY_PARSER_ERRORS: Record<string, { statusCode: number; code: string; message: string }> = {
  'entity.parse.failed': { statusCode: 400, code: 'INVALID_JSON', message: '请求体不是合法的 JSON' },
  'entity.verify.failed': { statusCode: 400, code: 'INVALID_BODY', message: '请求体校验失败' },
  'entity.too.large': { statusCode: 413, code: 'PAYLOAD_TOO_LARGE', message: '请求体过大' },
  'request.aborted': { statusCode: 400, code: 'REQUEST_ABORTED', message: '请求被中断' },
  'request.size.invalid': { statusCode: 400, code: 'INVALID_CONTENT_LENGTH', message: 'Content-Length 与实际请求体不一致' },
  'encoding.unsupported': { statusCode: 415, code: 'UNSUPPORTED_MEDIA_TYPE', message: '不支持的 Content-Encoding' },
  'charset.unsupported': { statusCode: 415, code: 'UNSUPPORTED_MEDIA_TYPE', message: '不支持的字符集' },
};

/** 兼容未携带 type 的 body-parser JSON 解析错误（SyntaxError + status 400 + body） */
function isLegacyJsonParseError(err: unknown): boolean {
  return err instanceof SyntaxError && (err as { status?: unknown }).status === 400 && 'body' in err;
}

export function notFound(req: Request, res: Response, next: NextFunction) {
  const error: AppError = new Error(`接口不存在: ${req.originalUrl}`);
  error.statusCode = 404;
  error.code = 'NOT_FOUND';
  next(error);
}

/**
 * 统一错误响应：
 *   - Zod 校验失败 → 422 VALIDATION_ERROR（后台/公开写接口一致）
 *   - JSON 语法错误 → 400 INVALID_JSON
 *   - 请求体/文件过大 → 413 PAYLOAD_TOO_LARGE
 *   - 其他 4xx 使用路由指定的 code，未指定时按状态码给默认 code
 *   - 5xx 统一 SERVER_ERROR，不向外泄漏内部异常信息
 */
export function errorHandler(
  err: AppError,
  req: Request,
  res: Response,
  _next: NextFunction,
) {
  // body-parser / multer 等中间件把状态与类型挂在 err.status / err.type 上
  const meta = err as unknown as { status?: unknown; type?: string };
  const rawStatus =
    err.statusCode ?? (typeof meta.status === 'number' ? meta.status : 500);

  let statusCode = rawStatus;
  let code = err.code;
  let message = err.message ?? '服务器内部错误';
  let details = err.details;

  const parserError =
    typeof meta.type === 'string' ? BODY_PARSER_ERRORS[meta.type] : undefined;

  if (err instanceof ZodError) {
    statusCode = 422;
    code = 'VALIDATION_ERROR';
    message = err.errors[0]?.message ?? '参数校验失败';
    details = { errors: err.errors.map((e) => e.message) };
  } else if (err instanceof multer.MulterError) {
    statusCode = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    code = err.code === 'LIMIT_FILE_SIZE' ? 'PAYLOAD_TOO_LARGE' : 'UPLOAD_ERROR';
    message =
      err.code === 'LIMIT_FILE_SIZE'
        ? `上传文件过大，单个文件不能超过 ${formatMB(MAX_DOCUMENT_UPLOAD_BYTES)}`
        : `上传失败：${err.message}`;
  } else if (parserError) {
    // body-parser（express.json / urlencoded）错误：按 type 稳定映射，忽略其自带 status 差异
    statusCode = parserError.statusCode;
    code = parserError.code;
    message = parserError.message;
  } else if (isLegacyJsonParseError(err)) {
    statusCode = 400;
    code = 'INVALID_JSON';
    message = '请求体不是合法的 JSON';
  } else if (rawStatus === 413) {
    // 仅有状态码、没有 type 的超限错误，也要给出稳定 code
    statusCode = 413;
    code = code ?? 'PAYLOAD_TOO_LARGE';
    message = err.message || '请求体过大';
  }

  if (statusCode >= 500) {
    code = 'SERVER_ERROR';
    message = '服务器内部错误';
    details = undefined;
  } else {
    code = code ?? DEFAULT_CODES[statusCode] ?? 'ERROR';
  }

  const logPayload = {
    message: err.message,
    stack: err.stack,
    path: req.originalUrl,
    method: req.method,
    statusCode,
    code,
  };
  if (statusCode >= 500) {
    logger.error(logPayload);
  } else {
    logger.warn(logPayload);
  }

  res.status(statusCode).json({
    code,
    message,
    ...(details === undefined ? {} : { details }),
  });
}
