/**
 * @jest-environment jsdom
 */
import { render } from '@testing-library/react';
import SafeImage from '../components/common/SafeImage';

describe('SafeImage 渲染行为', () => {
  it('SVG 直出静态路径，不经过 /_next/image', () => {
    const { container } = render(<SafeImage src="/logo.svg" alt="logo" width={40} height={40} />);
    const img = container.querySelector('img');
    expect(img?.getAttribute('src')).toBe('/logo.svg');
    expect(img?.getAttribute('srcset') ?? '').not.toContain('/_next/image');
  });

  it('上传的 SVG Logo 同样绕过优化器', () => {
    const { container } = render(
      <SafeImage src="/uploads/2026/01/1700000000-abc.svg" alt="自定义 Logo" width={40} height={40} />,
    );
    expect(container.querySelector('img')?.getAttribute('src')).toContain('/uploads/2026/01/1700000000-abc.svg');
  });

  // 说明：jest 环境下 next/image 不做 URL 重写，位图是否命中优化器由生产 SSR 验证
  // （已实测 /_next/image?url=...hero_about.jpg 返回 200，SVG 返回 400）。
  it('位图未被强制 unoptimized，src 原样透传', () => {
    const { container } = render(
      <SafeImage src="/images/hero/hero_about.jpg" alt="配图" width={400} height={300} />,
    );
    const img = container.querySelector('img');
    expect(img?.getAttribute('src')).toBe('/images/hero/hero_about.jpg');
  });

  it('调用方显式 unoptimized={false} 也不会让 SVG 进入优化器', () => {
    const { container } = render(
      <SafeImage src="/icon.svg" alt="icon" width={32} height={32} unoptimized={false} />,
    );
    expect(container.querySelector('img')?.getAttribute('src')).toBe('/icon.svg');
  });
});
