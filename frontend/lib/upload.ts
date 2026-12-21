// 上传体积/类型限制（与后端 multer 配置保持一致）：
// 选中文件时即校验并给出可读提示，避免用户等待一次注定失败的请求。
export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 图片 5MB（媒体库 / Logo）
export const MAX_DOCUMENT_SIZE_BYTES = 50 * 1024 * 1024; // 产品资料文档 50MB

export const IMAGE_SIZE_LABEL = '5MB';
export const DOCUMENT_SIZE_LABEL = '50MB';

// 媒体库图片（后端 media.ts：jpg/jpeg/png/gif/webp）
const IMAGE_MIME_TYPES = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'];
const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
export const IMAGE_ACCEPT = [...IMAGE_MIME_TYPES, ...IMAGE_EXTENSIONS].join(',');

// Logo 额外支持 svg（后端 logo.ts）
const LOGO_MIME_TYPES = [...IMAGE_MIME_TYPES, 'image/svg+xml'];
const LOGO_EXTENSIONS = [...IMAGE_EXTENSIONS, '.svg'];
export const LOGO_ACCEPT = [...LOGO_MIME_TYPES, ...LOGO_EXTENSIONS].join(',');

// 产品资料文档（后端 admin.ts：pdf/doc/docx/xls/xlsx/ppt/pptx/zip/rar/7z）
export const DOCUMENT_EXTENSIONS = ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', '.zip', '.rar', '.7z'];
export const DOCUMENT_ACCEPT = DOCUMENT_EXTENSIONS.join(',');

const DOCUMENT_LABEL = DOCUMENT_EXTENSIONS.map((e) => e.slice(1)).join('/');

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function extname(name: string): string {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i).toLowerCase() : '';
}

function matchesType(file: File, mimes: string[], extensions: string[]): boolean {
  if (file.type && mimes.includes(file.type)) return true;
  return extensions.includes(extname(file.name));
}

function tooLargeMessage(file: File, maxBytes: number, label: string): string {
  return `文件「${file.name}」为 ${formatFileSize(file.size)}，超过 ${label} 上限，请压缩或拆分后再上传`;
}

/** 图片校验：体积 + 类型（媒体库/Logo）。通过返回 null，否则返回可直接展示的提示文案 */
export function validateImageFile(file: File, options?: { allowSvg?: boolean }): string | null {
  const allowSvg = Boolean(options?.allowSvg);
  const mimes = allowSvg ? LOGO_MIME_TYPES : IMAGE_MIME_TYPES;
  const extensions = allowSvg ? LOGO_EXTENSIONS : IMAGE_EXTENSIONS;
  if (!matchesType(file, mimes, extensions)) {
    const formats = allowSvg ? 'png/jpg/jpeg/svg/webp/gif' : 'jpg/jpeg/png/gif/webp';
    return `文件「${file.name}」格式不支持，仅支持 ${formats}`;
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return tooLargeMessage(file, MAX_IMAGE_SIZE_BYTES, IMAGE_SIZE_LABEL);
  }
  return null;
}

/** 产品资料文档校验：体积 + 扩展名。通过返回 null，否则返回可直接展示的提示文案 */
export function validateDocumentFile(file: File): string | null {
  if (!DOCUMENT_EXTENSIONS.includes(extname(file.name))) {
    return `文件「${file.name}」格式不支持，仅支持 ${DOCUMENT_LABEL} 文档`;
  }
  if (file.size > MAX_DOCUMENT_SIZE_BYTES) {
    return tooLargeMessage(file, MAX_DOCUMENT_SIZE_BYTES, DOCUMENT_SIZE_LABEL);
  }
  return null;
}
