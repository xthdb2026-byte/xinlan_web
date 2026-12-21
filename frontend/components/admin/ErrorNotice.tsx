'use client';

import Link from 'next/link';
import { AlertCircle, LogIn, RefreshCw } from 'lucide-react';
import { normalizeApiError } from '@/lib/apiError';

interface ErrorNoticeProps {
  /** 原始错误对象（统一由 normalizeApiError 解析）或已拼好的文案 */
  error: unknown;
  /** 传入后展示「重试」按钮（仅对可重试错误生效） */
  onRetry?: () => void;
  className?: string;
}

/** 后台统一错误提示块：区分校验失败 / 数据格式 / 体积超限 / 登录失效 / 无权限，并按需给出重试入口 */
export default function ErrorNotice({ error, onRetry, className = '' }: ErrorNoticeProps) {
  if (!error) return null;
  const normalized =
    typeof error === 'string'
      ? { title: '', message: error, retryable: false, shouldRelogin: false, fieldErrors: [] as string[] }
      : normalizeApiError(error);

  return (
    <div
      role="alert"
      className={`flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600 ${className}`}
    >
      <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
      <div className="min-w-0 flex-1">
        {normalized.title && <p className="font-medium">{normalized.title}</p>}
        <p className={normalized.title ? 'mt-0.5 text-red-600/90' : ''}>{normalized.message}</p>
        {normalized.fieldErrors.length > 1 && (
          <ul className="mt-1 list-inside list-disc text-xs text-red-600/90">
            {normalized.fieldErrors.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {normalized.shouldRelogin && (
          <Link
            href="/admin/login"
            className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-red-700"
          >
            <LogIn className="h-3.5 w-3.5" />
            重新登录
          </Link>
        )}
        {onRetry && normalized.retryable && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1 rounded-md border border-red-300 px-2.5 py-1 text-xs font-medium text-red-600 transition-colors hover:bg-red-100"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            重试
          </button>
        )}
      </div>
    </div>
  );
}
