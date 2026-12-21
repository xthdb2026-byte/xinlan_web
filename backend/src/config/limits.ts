/**
 * 上传与请求体大小上限（单一事实来源）
 * 注意：Nginx 的 client_max_body_size 必须 ≥ MAX_DOCUMENT_UPLOAD_BYTES，
 * 示例配置取 60m（给 multipart 边界/表单开销留余量）；修改本文件后需同步
 * deploy/nginx.conf.example 与 DEPLOY.md / deploy/ALIYUN_DEPLOY.md。
 */
export const MB = 1024 * 1024;

/** 图片上传上限（媒体库 / Logo），前端提示文案同为 5MB */
export const MAX_IMAGE_UPLOAD_BYTES = 5 * MB;

/** 产品资料文档上传上限（pdf/doc/zip 等），也是整个站点允许的最大请求体 */
export const MAX_DOCUMENT_UPLOAD_BYTES = 50 * MB;

/** JSON 请求体上限（不含 multipart 文件上传） */
export const MAX_JSON_BODY_BYTES = 10 * MB;

/** 人类可读的 MB 文案，用于错误提示 */
export function formatMB(bytes: number): string {
  return `${Math.round(bytes / MB)}MB`;
}
