import { isSvgSource } from '../components/common/SafeImage';

describe('isSvgSource', () => {
  it('识别本地静态 SVG', () => {
    expect(isSvgSource('/logo.svg')).toBe(true);
    expect(isSvgSource('/icon.svg')).toBe(true);
  });

  it('识别上传目录的 SVG 及查询串/锚点', () => {
    expect(isSvgSource('/uploads/2026/01/123-abc.svg')).toBe(true);
    expect(isSvgSource('/logo.svg?v=2')).toBe(true);
    expect(isSvgSource('/logo.svg#top')).toBe(true);
    expect(isSvgSource('/uploads/a.SVG')).toBe(true);
  });

  it('识别 SVG data URI', () => {
    expect(isSvgSource('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=')).toBe(true);
  });

  it('普通位图不走旁路', () => {
    expect(isSvgSource('/images/hero/hero_home.jpg')).toBe(false);
    expect(isSvgSource('/uploads/2026/01/a.webp')).toBe(false);
    expect(isSvgSource('https://images.unsplash.com/photo-1')).toBe(false);
    expect(isSvgSource('data:image/png;base64,AAAA')).toBe(false);
  });

  it('非字符串 src（静态导入对象）不判定为 SVG', () => {
    expect(isSvgSource({ src: '/a.png', height: 10, width: 10 })).toBe(false);
  });
});
