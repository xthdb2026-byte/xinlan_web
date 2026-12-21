import createDOMPurify from 'dompurify';
import { JSDOM } from 'jsdom';

/**
 * SVG 安全清洗（服务端）：
 *  - 采用 DOMPurify 的 SVG profile，剥离 <script>、<foreignObject>、事件属性、
 *    外部引用（href/src 仅允许 #fragment）、style 标签/属性与动画触发元素
 *  - 清洗后仍保留矢量 SVG（不做栅格化），并补齐根节点的 xmlns 命名空间
 *  - 任何无法解析为 SVG 的内容一律抛 SvgSanitizeError，由上传接口拒绝
 */

const window = new JSDOM('').window;
const purify = createDOMPurify(window as never);

/** 只保留 Logo 所需的矢量元素，未列出的标签/属性一律丢弃 */
const ALLOWED_TAGS = [
  'svg',
  'g',
  'defs',
  'symbol',
  'use',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
  'title',
  'desc',
  'linearGradient',
  'radialGradient',
  'stop',
  'clipPath',
  'mask',
  'pattern',
];

const ALLOWED_ATTR = [
  'xmlns',
  'xmlns:xlink',
  'viewBox',
  'width',
  'height',
  'x',
  'y',
  'x1',
  'y1',
  'x2',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'd',
  'points',
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-opacity',
  'stroke-miterlimit',
  'opacity',
  'transform',
  'offset',
  'stop-color',
  'stop-opacity',
  'gradientUnits',
  'gradientTransform',
  'spreadMethod',
  'id',
  'class',
  'clip-path',
  'clip-rule',
  'mask',
  'patternUnits',
  'patternContentUnits',
  'patternTransform',
  'preserveAspectRatio',
  'text-anchor',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'letter-spacing',
  'word-spacing',
  'dominant-baseline',
  'alignment-baseline',
  'dx',
  'dy',
  'rotate',
  'href',
  'xlink:href',
  'role',
  'aria-label',
  'aria-hidden',
  'focusable',
];


/**
 * DOMPurify 的 ALLOWED_URI_REGEXP 会作用于所有属性值，直接改成 /^#/ 会误删
 * width/fill 等非 URI 属性。这里改用 hook 精确限制引用类属性：
 *  - href / xlink:href 只允许 #fragment
 *  - fill / stroke / filter / mask / clip-path 中的 url() 只允许 url(#...)
 *  - 任何属性值命中 javascript:/vbscript:/data: 一律移除
 */
purify.addHook('afterSanitizeAttributes', (node) => {
  const el = node as unknown as {
    getAttribute?: (name: string) => string | null;
    removeAttribute?: (name: string) => void;
    attributes?: ArrayLike<{ name: string; value: string }>;
  };
  if (!el.getAttribute || !el.removeAttribute) return;

  for (const name of ['href', 'xlink:href']) {
    const value = el.getAttribute(name);
    if (value != null && !value.trim().startsWith('#')) el.removeAttribute(name);
  }

  for (const name of ['fill', 'stroke', 'filter', 'mask', 'clip-path']) {
    const value = el.getAttribute(name);
    if (value && /url\(/i.test(value) && !/^url\(\s*['"]?#/i.test(value.trim())) {
      el.removeAttribute(name);
    }
  }

  if (el.attributes) {
    for (let i = 0; i < el.attributes.length; i += 1) {
      const attr = el.attributes[i];
      if (/javascript:|vbscript:|data:/i.test(attr.value)) {
        el.removeAttribute(attr.name);
      }
    }
  }
});


const FORBID_TAGS = [
  'script',
  'foreignObject',
  'iframe',
  'object',
  'embed',
  'image',
  'a',
  'audio',
  'video',
  'animate',
  'animateTransform',
  'animateMotion',
  'set',
  'style',
  'handler',
];

export class SvgSanitizeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SvgSanitizeError';
  }
}

const SVG_ROOT = /<svg[\s>]/i;

export function sanitizeSvg(input: Buffer | string): string {
  const source = typeof input === 'string' ? input : input.toString('utf8');
  if (!source.trim() || !SVG_ROOT.test(source)) {
    throw new SvgSanitizeError('文件内容不是有效的 SVG');
  }

  let clean = purify.sanitize(source, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    FORBID_TAGS,
    FORBID_ATTR: ['style'],
    KEEP_CONTENT: false,
  });

  if (!SVG_ROOT.test(clean)) {
    throw new SvgSanitizeError('SVG 内容为空或格式不受支持');
  }

  // 静态文件独立打开时需要命名空间；DOMPurify 序列化后可能省略
  if (!/<svg[^>]*\sxmlns=/i.test(clean)) {
    clean = clean.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (/xlink:href/i.test(clean) && !/xmlns:xlink=/i.test(clean)) {
    clean = clean.replace(
      /<svg/i,
      '<svg xmlns:xlink="http://www.w3.org/1999/xlink"',
    );
  }

  return clean;
}
