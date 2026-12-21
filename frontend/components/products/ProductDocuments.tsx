import { Download, FileText } from 'lucide-react';
import { getMediaUrl } from '@/lib/api';
import { formatFileSize } from '@/lib/upload';
import { documentCategoryLabel } from '@/lib/productDocument';
import type { ProductDocumentPublic } from '@/lib/types';

interface ProductDocumentsProps {
  /** 来自 GET /api/products/:slug 的 data.documents（仅已发布资料，按 sortOrder 升序） */
  documents?: ProductDocumentPublic[] | null;
}

/**
 * 产品详情页「资料下载」区块：
 * 无资料时整体不渲染；/uploads 站内路径与外链都由 getMediaUrl 统一处理。
 */
export default function ProductDocuments({ documents }: ProductDocumentsProps) {
  const items = (documents ?? []).filter((doc) => doc && doc.fileUrl);
  if (items.length === 0) return null;

  // 后端已按 sortOrder 升序返回，这里做一次稳定兜底排序，避免接口顺序变化影响展示
  const ordered = [...items].sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));

  return (
    <div className="mt-16">
      <h2 className="mb-6 flex items-center gap-2 text-xl font-bold text-ink">
        <FileText className="h-5 w-5 text-brand" />
        资料下载
      </h2>
      <ul className="divide-y divide-ink-100 overflow-hidden rounded-2xl border border-ink-100 bg-white">
        {ordered.map((doc) => {
          const categoryLabel = documentCategoryLabel(doc.category);
          const version = doc.version?.trim();
          return (
            <li
              key={doc.id}
              className="flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-ink-50/60 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2">
                  {categoryLabel && (
                    <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand">
                      {categoryLabel}
                    </span>
                  )}
                  <span className="font-medium text-ink">{doc.title}</span>
                  {version && (
                    <span className="rounded bg-ink-50 px-2 py-0.5 text-xs text-ink-500 ring-1 ring-ink-100">
                      {version}
                    </span>
                  )}
                </p>
                <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-400">
                  <span className="truncate">{doc.fileName}</span>
                  {doc.fileSize > 0 && <span>{formatFileSize(doc.fileSize)}</span>}
                </p>
              </div>
              <a
                href={getMediaUrl(doc.fileUrl)}
                target="_blank"
                rel="noopener noreferrer"
                download={doc.fileName || undefined}
                className="inline-flex flex-shrink-0 items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-4 py-2 text-sm font-semibold text-brand-700 transition-colors hover:bg-brand-100"
                aria-label={`下载 ${doc.title}`}
              >
                <Download className="h-4 w-4" />
                下载
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
