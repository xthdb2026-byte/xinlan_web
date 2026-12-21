import Image, { type ImageProps } from 'next/image';

/**
 * 判断图片地址是否为 SVG（本地静态资源、后端上传的 Logo、data URI）。
 * SVG 不能经过 Next.js 图片优化器（存在已知 RCE 公告，已关闭 dangerouslyAllowSVG），
 * 因此这类地址一律绕过优化器、直接引用静态路径。
 */
export function isSvgSource(src: ImageProps['src']): boolean {
  if (typeof src !== 'string') return false;
  const path = src.split('?')[0].split('#')[0].toLowerCase();
  return path.endsWith('.svg') || path.startsWith('data:image/svg+xml');
}

/**
 * next/image 的安全包装：SVG 自动 unoptimized（直出 /logo.svg、/uploads/xxx.svg），
 * 其余图片仍走 /_next/image 优化。用于所有可能承载上传/配置图片的组件。
 */
export default function SafeImage({ src, alt, unoptimized, ...rest }: ImageProps) {
  // SVG 一律强制绕过优化器（即使调用方显式传了 unoptimized={false}）
  const bypass = isSvgSource(src) ? true : unoptimized;
  return <Image {...rest} src={src} alt={alt} unoptimized={bypass} />;
}
