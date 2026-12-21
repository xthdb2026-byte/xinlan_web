'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FileText,
  Plus,
  Pencil,
  Trash2,
  Upload,
  Loader2,
  Download,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';
import Modal from '@/components/admin/Modal';
import ErrorNotice from '@/components/admin/ErrorNotice';
import {
  getAdminProductDocuments,
  getAdminList,
  createProductDocument,
  updateProductDocument,
  deleteProductDocument,
  uploadProductDocument,
  getMediaUrl,
} from '@/lib/api';
import type {
  PaginatedData,
  ProductDocumentItem,
  ProductDocumentInput,
  ProductDocumentCategory,
  ProductItem,
} from '@/lib/types';
import { DOCUMENT_ACCEPT, DOCUMENT_SIZE_LABEL, validateDocumentFile, formatFileSize } from '@/lib/upload';

const PAGE_SIZE = 10;

const CATEGORY_OPTIONS: { value: ProductDocumentCategory; label: string }[] = [
  { value: 'whitepaper', label: '白皮书' },
  { value: 'manual', label: '产品手册' },
  { value: 'driver', label: '驱动' },
  { value: 'sdk', label: 'SDK 开发包' },
  { value: 'datasheet', label: '规格参数' },
  { value: 'other', label: '其他资料' },
];

const CATEGORY_LABEL: Record<ProductDocumentCategory, string> = CATEGORY_OPTIONS.reduce(
  (acc, item) => ({ ...acc, [item.value]: item.label }),
  {} as Record<ProductDocumentCategory, string>,
);

interface DocForm {
  id?: number;
  productId: number | '';
  title: string;
  category: ProductDocumentCategory;
  version: string;
  description: string;
  fileName: string;
  fileUrl: string;
  fileType: string;
  fileSize: number;
  sortOrder: number;
  status: 'active' | 'inactive';
}

const EMPTY_FORM: DocForm = {
  productId: '',
  title: '',
  category: 'manual',
  version: '',
  description: '',
  fileName: '',
  fileUrl: '',
  fileType: '',
  fileSize: 0,
  sortOrder: 0,
  status: 'active',
};

function formatDate(value?: string | null): string {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleString('zh-CN', { hour12: false });
  } catch {
    return value;
  }
}

export default function AdminProductDocumentsPage() {
  const [data, setData] = useState<PaginatedData<ProductDocumentItem> | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);

  // 产品下拉选项（复用后台产品列表，结构为 { items, total }）
  const [products, setProducts] = useState<ProductItem[]>([]);

  // 表单弹窗
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState<DocForm>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [formError, setFormError] = useState<unknown>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [confirmDelete, setConfirmDelete] = useState<ProductDocumentItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const total = data?.pagination.total ?? 0;
  const totalPages = data?.pagination.totalPages ?? 1;

  const fetchData = useCallback(async (targetPage = 1) => {
    setLoading(true);
    setError(null);
    try {
      // 后端返回嵌套分页 { items, pagination }，total 从 pagination 中读取
      const result = await getAdminProductDocuments({ page: targetPage, pageSize: PAGE_SIZE });
      setData(result);
      setPage(result.pagination.page);
    } catch (err: unknown) {
      setError(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData(1);
  }, [fetchData]);

  useEffect(() => {
    getAdminList<ProductItem>('products', 1, 100)
      .then((res) => setProducts(res.items))
      .catch(() => setProducts([]));
  }, []);

  const productName = useMemo(() => {
    const map = new Map(products.map((p) => [p.id, p.name]));
    return (item: ProductDocumentItem) => item.product?.name ?? map.get(item.productId) ?? `#${item.productId}`;
  }, [products]);

  const openCreate = () => {
    setForm({ ...EMPTY_FORM });
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (item: ProductDocumentItem) => {
    setForm({
      id: item.id,
      productId: item.productId,
      title: item.title,
      category: item.category,
      version: item.version ?? '',
      description: item.description ?? '',
      fileName: item.fileName,
      fileUrl: item.fileUrl,
      fileType: item.fileType,
      fileSize: item.fileSize,
      sortOrder: item.sortOrder,
      status: item.status,
    });
    setFormError(null);
    setModalOpen(true);
  };

  /** 上传文档：先上传拿 {fileName,fileUrl,fileType,fileSize}（无 id），再随表单提交创建记录 */
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const message = validateDocumentFile(file);
    if (message) {
      setFormError(message);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setFormError(null);
    setUploading(true);
    try {
      const uploaded = await uploadProductDocument(file);
      setForm((prev) => ({
        ...prev,
        fileName: uploaded.fileName,
        fileUrl: uploaded.fileUrl,
        fileType: uploaded.fileType,
        fileSize: uploaded.fileSize,
        // 标题为空时用文件名（去掉扩展名）做默认标题
        title: prev.title || uploaded.fileName.replace(/\.[^.]+$/, ''),
      }));
    } catch (err: unknown) {
      setFormError(err);
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async () => {
    setFormError(null);
    if (!form.productId) {
      setFormError('请选择所属产品');
      return;
    }
    if (!form.title.trim()) {
      setFormError('请填写文档标题');
      return;
    }
    if (!form.fileUrl.trim()) {
      setFormError(`请先上传文档，或填写外链地址（≤ ${DOCUMENT_SIZE_LABEL}，支持 pdf/doc/docx/xls/ppt/zip 等）`);
      return;
    }

    const payload: ProductDocumentInput = {
      productId: Number(form.productId),
      title: form.title.trim(),
      description: form.description.trim() || null,
      category: form.category,
      fileName: form.fileName.trim() || form.title.trim(),
      fileUrl: form.fileUrl.trim(),
      fileType: form.fileType.trim() || (/^https?:\/\//i.test(form.fileUrl) ? 'external' : 'application/octet-stream'),
      fileSize: form.fileSize || 0,
      version: form.version.trim() || null,
      sortOrder: Number(form.sortOrder) || 0,
      status: form.status,
    };

    setSaving(true);
    try {
      if (form.id) await updateProductDocument(form.id, payload);
      else await createProductDocument(payload);
      setModalOpen(false);
      await fetchData(form.id ? page : 1);
    } catch (err: unknown) {
      setFormError(err);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    setError(null);
    try {
      await deleteProductDocument(confirmDelete.id);
      setConfirmDelete(null);
      await fetchData(data && data.items.length === 1 && page > 1 ? page - 1 : page);
    } catch (err: unknown) {
      setConfirmDelete(null);
      setError(err);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-ink">资料文档</h1>
          <p className="mt-1 text-sm text-ink-500">
            产品白皮书 / 手册 / 驱动等资料的维护，共 <span className="font-semibold text-ink">{total}</span> 条。
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => fetchData(page)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-ink-200 px-3 py-2 text-sm font-medium text-ink-600 transition-colors hover:border-brand-300 hover:text-brand disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            刷新
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-600"
          >
            <Plus className="h-4 w-4" />
            新建文档
          </button>
        </div>
      </div>

      {error ? <ErrorNotice error={error} onRetry={() => fetchData(page)} /> : null}

      <div className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-ink-100">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-ink-50/70 text-left text-xs font-semibold uppercase tracking-wide text-ink-500">
              <tr>
                <th className="px-4 py-3">文档</th>
                <th className="px-4 py-3">所属产品</th>
                <th className="px-4 py-3">分类</th>
                <th className="px-4 py-3">版本</th>
                <th className="px-4 py-3">大小</th>
                <th className="px-4 py-3 text-center">下载量</th>
                <th className="px-4 py-3 text-center">状态</th>
                <th className="px-4 py-3">更新时间</th>
                <th className="px-4 py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ink-100">
              {loading && !data ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-ink-400">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                  </td>
                </tr>
              ) : data && data.items.length > 0 ? (
                data.items.map((item) => (
                  <tr key={item.id} className="hover:bg-ink-50/40">
                    <td className="px-4 py-3">
                      <div className="flex items-start gap-2">
                        <FileText className="mt-0.5 h-4 w-4 flex-shrink-0 text-brand" />
                        <div className="min-w-0">
                          <p className="truncate font-medium text-ink">{item.title}</p>
                          <p className="truncate text-xs text-ink-400">{item.fileName}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-ink-600">{productName(item)}</td>
                    <td className="px-4 py-3 text-ink-600">{CATEGORY_LABEL[item.category] ?? item.category}</td>
                    <td className="px-4 py-3 text-ink-600">{item.version || '—'}</td>
                    <td className="px-4 py-3 text-ink-600">
                      {item.fileSize > 0 ? formatFileSize(item.fileSize) : '外链'}
                    </td>
                    <td className="px-4 py-3 text-center text-ink-600">{item.downloadCount}</td>
                    <td className="px-4 py-3 text-center">
                      {item.status === 'active' ? (
                        <span className="inline-flex rounded-md bg-green-50 px-2 py-0.5 text-xs font-medium text-green-700 ring-1 ring-green-200">
                          启用
                        </span>
                      ) : (
                        <span className="inline-flex rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700 ring-1 ring-amber-200">
                          停用
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-ink-500">{formatDate(item.updatedAt)}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <a
                          href={getMediaUrl(item.fileUrl)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded p-1.5 text-ink-400 transition-colors hover:bg-ink-100 hover:text-brand"
                          aria-label={`下载「${item.title}」`}
                          title="下载/预览"
                        >
                          <Download className="h-4 w-4" />
                        </a>
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          className="rounded p-1.5 text-ink-400 transition-colors hover:bg-ink-100 hover:text-brand"
                          aria-label={`编辑「${item.title}」`}
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(item)}
                          className="rounded p-1.5 text-ink-400 transition-colors hover:bg-red-50 hover:text-red-600"
                          aria-label={`删除「${item.title}」`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-sm text-ink-400">
                    暂无资料文档，点击右上角「新建文档」上传
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* 分页：total 来自后端嵌套分页 pagination.total */}
        <div className="flex items-center justify-between border-t border-ink-100 px-4 py-3 text-sm text-ink-500">
          <span>
            共 <span className="font-semibold text-ink">{total}</span> 条 · 第 {page}/{Math.max(totalPages, 1)} 页
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => fetchData(page - 1)}
              disabled={loading || page <= 1}
              className="rounded-lg border border-ink-200 px-3 py-1.5 transition-colors hover:border-brand-300 hover:text-brand disabled:opacity-50"
            >
              上一页
            </button>
            <button
              type="button"
              onClick={() => fetchData(page + 1)}
              disabled={loading || page >= Math.max(totalPages, 1)}
              className="rounded-lg border border-ink-200 px-3 py-1.5 transition-colors hover:border-brand-300 hover:text-brand disabled:opacity-50"
            >
              下一页
            </button>
          </div>
        </div>
      </div>

      {/* 新建 / 编辑 */}
      <Modal
        open={modalOpen}
        title={form.id ? '编辑资料文档' : '新建资料文档'}
        onClose={() => (saving ? undefined : setModalOpen(false))}
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              disabled={saving}
              className="rounded-lg border border-ink-200 px-4 py-2 text-sm font-medium text-ink-600 transition-colors hover:border-ink-300 disabled:opacity-60"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={saving || uploading}
              className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-600 disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {form.id ? '保存修改' : '创建'}
            </button>
          </div>
        }
      >
        <div className="space-y-4">
          <ErrorNotice error={formError} />

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="doc-product" className="mb-1.5 block text-sm font-medium text-ink-700">
                所属产品 <span className="text-red-500">*</span>
              </label>
              <select
                id="doc-product"
                value={form.productId}
                onChange={(e) => setForm({ ...form, productId: Number(e.target.value) || '' })}
                className="w-full rounded-lg border border-ink-200 px-3 py-2 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
                disabled={saving}
              >
                <option value="">请选择产品</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="doc-title" className="mb-1.5 block text-sm font-medium text-ink-700">
                文档标题 <span className="text-red-500">*</span>
              </label>
              <input
                id="doc-title"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="如：XL-ITS-200 产品白皮书 V2.1"
                className="w-full rounded-lg border border-ink-200 px-3 py-2 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
                disabled={saving}
              />
            </div>
            <div>
              <label htmlFor="doc-category" className="mb-1.5 block text-sm font-medium text-ink-700">
                分类
              </label>
              <select
                id="doc-category"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value as ProductDocumentCategory })}
                className="w-full rounded-lg border border-ink-200 px-3 py-2 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
                disabled={saving}
              >
                {CATEGORY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="doc-version" className="mb-1.5 block text-sm font-medium text-ink-700">
                版本号
              </label>
              <input
                id="doc-version"
                value={form.version}
                onChange={(e) => setForm({ ...form, version: e.target.value })}
                placeholder="如 V2.1"
                className="w-full rounded-lg border border-ink-200 px-3 py-2 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
                disabled={saving}
              />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="doc-description" className="mb-1.5 block text-sm font-medium text-ink-700">
                描述
              </label>
              <textarea
                id="doc-description"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                rows={2}
                className="w-full rounded-lg border border-ink-200 px-3 py-2 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
                disabled={saving}
              />
            </div>
          </div>

          {/* 文件：上传（返回元信息，无 id）或填写外链 */}
          <div className="rounded-lg bg-ink-50/70 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink-700">
                  文档文件 <span className="text-red-500">*</span>
                </p>
                {form.fileUrl ? (
                  <p className="mt-1 flex items-center gap-2 truncate text-xs text-ink-500">
                    <FileText className="h-3.5 w-3.5 flex-shrink-0" />
                    <span className="truncate">{form.fileName || form.fileUrl}</span>
                    <span className="flex-shrink-0">
                      {form.fileSize > 0 ? formatFileSize(form.fileSize) : '外链'}
                    </span>
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-ink-400">
                    支持 pdf/doc/docx/xls/xlsx/ppt/pptx/zip/rar/7z，单个文件 ≤ {DOCUMENT_SIZE_LABEL}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={saving || uploading}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm font-medium text-brand-700 transition-colors hover:bg-brand-100 disabled:opacity-60"
                >
                  {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                  {uploading ? '上传中...' : form.fileUrl ? '重新上传' : '上传文档'}
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={DOCUMENT_ACCEPT}
                  className="hidden"
                  onChange={handleFileChange}
                />
              </div>
            </div>
            <div className="mt-2">
              <label htmlFor="doc-file-url" className="mb-1 block text-xs font-medium text-ink-500">
                或填写外链地址（http/https）
              </label>
              <input
                id="doc-file-url"
                value={form.fileUrl}
                onChange={(e) => setForm({ ...form, fileUrl: e.target.value, fileSize: 0, fileName: form.fileName || e.target.value })}
                placeholder="https://example.com/manual.pdf"
                className="w-full rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
                disabled={saving}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label htmlFor="doc-sort" className="mb-1.5 block text-sm font-medium text-ink-700">
                排序值
              </label>
              <input
                id="doc-sort"
                type="number"
                value={form.sortOrder}
                onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) })}
                className="w-full rounded-lg border border-ink-200 px-3 py-2 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
                disabled={saving}
              />
            </div>
            <div>
              <label htmlFor="doc-status" className="mb-1.5 block text-sm font-medium text-ink-700">
                状态
              </label>
              <select
                id="doc-status"
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as 'active' | 'inactive' })}
                className="w-full rounded-lg border border-ink-200 px-3 py-2 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
                disabled={saving}
              >
                <option value="active">启用</option>
                <option value="inactive">停用</option>
              </select>
            </div>
            {form.id ? (
              <div className="flex items-end">
                <span className="text-xs text-ink-400">ID #{form.id}</span>
              </div>
            ) : null}
          </div>
        </div>
      </Modal>

      {/* 删除确认 */}
      <Modal
        open={Boolean(confirmDelete)}
        title="删除资料文档"
        onClose={() => setConfirmDelete(null)}
        width="max-w-md"
        footer={
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setConfirmDelete(null)}
              className="rounded-lg border border-ink-200 px-4 py-2 text-sm font-medium text-ink-600 transition-colors hover:border-ink-300"
            >
              取消
            </button>
            <button
              type="button"
              onClick={handleDelete}
              disabled={deleting}
              className="inline-flex items-center gap-2 rounded-lg bg-red-500 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-600 disabled:opacity-60"
            >
              {deleting && <Loader2 className="h-4 w-4 animate-spin" />}
              确认删除
            </button>
          </div>
        }
      >
        <p className="text-sm text-ink-600">
          确定删除「{confirmDelete?.title}」？删除后文件与下载记录将一并移除，且不可恢复。
        </p>
        {confirmDelete && /^https?:\/\//i.test(confirmDelete.fileUrl) ? (
          <p className="mt-2 flex items-center gap-1 text-xs text-ink-400">
            <ExternalLink className="h-3.5 w-3.5" />
            该记录为外链文件，仅删除记录本身
          </p>
        ) : null}
      </Modal>
    </div>
  );
}
