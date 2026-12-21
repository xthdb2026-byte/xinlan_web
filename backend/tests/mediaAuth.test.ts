import request from 'supertest';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { closeDb, editorToken } from './helpers';

/**
 * 媒体库列表收敛：必须登录，且不回传服务端存储路径 filepath
 */

describe('GET /api/media 鉴权与字段最小化', () => {
  let mediaId = 0;

  beforeAll(async () => {
    const media = await prisma.media.create({
      data: {
        filename: 'probe.png',
        filepath: '2026/12/probe.png',
        url: '/uploads/2026/12/probe.png',
        mimeType: 'image/png',
        size: 1024,
      },
    });
    mediaId = media.id;
  });

  afterAll(async () => {
    await prisma.media.deleteMany({ where: { id: mediaId } });
    await closeDb();
  });

  it('未登录访问返回 401', async () => {
    const res = await request(app).get('/api/media');
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('UNAUTHORIZED');
  });

  it('登录后可读取，且响应不含 filepath', async () => {
    const res = await request(app)
      .get('/api/media')
      .set({ Authorization: `Bearer ${editorToken()}` });
    expect(res.status).toBe(200);

    const item = res.body.data.items.find((i: { id: number }) => i.id === mediaId);
    expect(item).toBeDefined();
    expect(item.url).toBe('/uploads/2026/12/probe.png');
    expect(item).not.toHaveProperty('filepath');
  });
});
