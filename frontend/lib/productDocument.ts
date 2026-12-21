import type { ProductDocumentCategory } from './types';

/** 资料分类的展示文案（后台表单与前台下载区共用，避免两处各写一份） */
export const PRODUCT_DOCUMENT_CATEGORY_OPTIONS: { value: ProductDocumentCategory; label: string }[] = [
  { value: 'whitepaper', label: '白皮书' },
  { value: 'manual', label: '产品手册' },
  { value: 'driver', label: '驱动' },
  { value: 'sdk', label: 'SDK 开发包' },
  { value: 'datasheet', label: '规格参数' },
  { value: 'other', label: '其他资料' },
];

export const PRODUCT_DOCUMENT_CATEGORY_LABELS = PRODUCT_DOCUMENT_CATEGORY_OPTIONS.reduce(
  (acc, item) => ({ ...acc, [item.value]: item.label }),
  {} as Record<ProductDocumentCategory, string>,
);

/** 分类兜底展示：后端返回未知分类时原样展示 */
export function documentCategoryLabel(category?: string | null): string {
  if (!category) return '';
  return PRODUCT_DOCUMENT_CATEGORY_LABELS[category as ProductDocumentCategory] ?? category;
}
