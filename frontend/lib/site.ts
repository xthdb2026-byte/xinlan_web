// 站点对外访问地址（用于 canonical / Open Graph / JSON-LD / sitemap / robots 的绝对地址）。
// - 优先读取 NEXT_PUBLIC_SITE_URL（构建时内联，Docker 需通过 build args 传入）
// - 未配置时回退到正式域名默认值，保证始终输出可用的绝对地址
const DEFAULT_SITE_URL = 'https://xinlanhengcheng.com';

export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || DEFAULT_SITE_URL
).replace(/\/+$/, '');

/** 拼接站点绝对地址；path 可为 '/about' 或 'about'，为空时返回站点根地址 */
export function siteUrl(path = ''): string {
  if (!path) return SITE_URL;
  return `${SITE_URL}${path.startsWith('/') ? '' : '/'}${path}`;
}
