import request from 'supertest';
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { adminHeader, closeDb } from './helpers';

/**
 * Logo SVG 上传加固：
 *  - 恶意 SVG 仍保留矢量格式，但脚本/foreignObject/事件属性/外链必须被剥离
 *  - 正常 PNG 上传流程不受影响
 *  - 非 SVG 内容伪装成 .svg 直接拒绝且不落库
 */

const UPLOAD_ROOT = path.resolve(process.cwd(), 'uploads');
const trackedFilepaths: string[] = [];

function fileOf(filepath: string) {
  return path.join(UPLOAD_ROOT, filepath);
}

function track(filepath: string) {
  trackedFilepaths.push(filepath);
  return filepath;
}

const EVIL_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40" viewBox="0 0 120 40" onload="alert(1)">
  <script>alert('xss')</script>
  <foreignObject width="120" height="40">
    <body xmlns="http://www.w3.org/1999/xhtml"><img src=x onerror="alert(1)"></body>
  </foreignObject>
  <a href="javascript:alert(1)"><rect width="20" height="20" onclick="alert(1)"/></a>
  <image href="https://evil.example/payload.png" width="20" height="20"/>
  <use href="https://evil.example/sprite.svg#icon"/>
  <use href="#safe-icon"/>
  <defs><linearGradient id="g"><stop offset="0" stop-color="#0055ff"/></linearGradient></defs>
  <rect x="0" y="0" width="120" height="40" fill="url(#g)"/>
</svg>`;

describe('Logo SVG 上传安全', () => {
  afterAll(async () => {
    if (trackedFilepaths.length) {
      await prisma.media.deleteMany({ where: { filepath: { in: trackedFilepaths } } });
      for (const filepath of trackedFilepaths) {
        const file = fileOf(filepath);
        if (fs.existsSync(file)) fs.unlinkSync(file);
      }
    }
    await closeDb();
  });

  it('恶意 SVG 被清洗后仍以 SVG 保存', async () => {
    const res = await request(app)
      .post('/api/admin/logo/upload')
      .set(adminHeader())
      .attach('file', Buffer.from(EVIL_SVG), {
        filename: 'evil-logo.svg',
        contentType: 'image/svg+xml',
      });

    expect(res.status).toBe(201);
    const media = res.body.data;
    track(media.filepath);
    expect(media.mimeType).toBe('image/svg+xml');

    const saved = fs.readFileSync(fileOf(media.filepath), 'utf8');
    expect(saved).toMatch(/^<svg[\s>]/);
    expect(saved).toContain('viewBox="0 0 120 40"');
    expect(saved).toContain('fill="url(#g)"');
    expect(saved).toContain('href="#safe-icon"');

    for (const bad of [
      '<script',
      'foreignObject',
      'onload',
      'onclick',
      'javascript:',
      '<image',
      '<a ',
      'evil.example',
    ]) {
      expect(saved.toLowerCase()).not.toContain(bad.toLowerCase());
    }

    // 落库大小应为清洗后的实际字节数
    expect(media.size).toBe(Buffer.byteLength(saved, 'utf8'));
  });

  it('正常 PNG Logo 上传流程不受影响', async () => {
    const png = await sharp({
      create: { width: 48, height: 24, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .png()
      .toBuffer();

    const res = await request(app)
      .post('/api/admin/logo/upload')
      .set(adminHeader())
      .attach('file', png, { filename: 'logo.png', contentType: 'image/png' });

    expect(res.status).toBe(201);
    const media = res.body.data;
    track(media.filepath);
    expect(media.mimeType).toBe('image/png');
    expect(media.width).toBe(48);
    expect(media.height).toBe(24);
    expect(fs.existsSync(fileOf(media.filepath))).toBe(true);
  });

  it('非 SVG 内容伪装成 .svg 被拒绝且不落库', async () => {
    const before = await prisma.media.count();
    const res = await request(app)
      .post('/api/admin/logo/upload')
      .set(adminHeader())
      .attach('file', Buffer.from('<html><body>not svg</body></html>'), {
        filename: 'fake.svg',
        contentType: 'image/svg+xml',
      });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('INVALID_SVG');
    expect(await prisma.media.count()).toBe(before);
  });
});
