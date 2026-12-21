import request from 'supertest';
import app from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import { adminHeader, closeDb } from '../helpers';

/**
 * 全局响应信封契约（以 utils/response.ts 与各路由实际封装为准）：
 *   成功：{ code: 'OK', data: ... }
 *   失败：{ code, message }（不包含 data）
 * 字段被删除、重命名或信封形态变化时本文件必须失败。
 */

const stamp = Date.now();
const slug = `contract-envelope-${stamp}`;

const NEWS_DETAIL_KEYS = [
  'category',
  'content',
  'coverImage',
  'createdAt',
  'id',
  'publishedAt',
  'slug',
  'status',
  'summary',
  'tags',
  'title',
  'updatedAt',
  'viewCount',
].sort();

describe('响应信封契约', () => {
  beforeAll(async () => {
    await prisma.news.create({
      data: {
        title: '契约测试新闻',
        slug,
        summary: '摘要',
        content: '正文',
        category: '公司动态',
        tags: '契约,测试',
        status: 'published',
        publishedAt: new Date(),
      },
    });
    await prisma.solution.create({
      data: {
        title: '契约测试方案',
        slug: `contract-solution-${stamp}`,
        industry: '政务',
        content: '正文',
        status: 'active',
      },
    });
  });

  afterAll(async () => {
    await prisma.news.deleteMany({ where: { slug } });
    await prisma.solution.deleteMany({ where: { slug: `contract-solution-${stamp}` } });
    await closeDb();
  });

  it('成功响应固定为 { code: "OK", data }', async () => {
    const res = await request(app).get(`/api/news/${slug}`);

    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(['code', 'data']);
    expect(res.body.code).toBe('OK');
    expect(res.body.data).toBeTruthy();
    // 关键字段一个都不能少（详情直接返回 Prisma 模型）
    expect(Object.keys(res.body.data).sort()).toEqual(NEWS_DETAIL_KEYS);
    expect(res.body.data.slug).toBe(slug);
    expect(typeof res.body.data.publishedAt).toBe('string');
  });

  it('数组型数据统一放在 data 下，不直接作为响应根', async () => {
    const res = await request(app).get('/api/solutions');

    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(['code', 'data']);
    expect(res.body.code).toBe('OK');
    expect(Array.isArray(res.body.data)).toBe(true);
  });

  it('业务错误响应固定为 { code, message }，且不带 data', async () => {
    const res = await request(app).get(`/api/news/not-exist-${stamp}`);

    expect(res.status).toBe(404);
    expect(Object.keys(res.body).sort()).toEqual(['code', 'message']);
    expect(res.body.code).toBe('NOT_FOUND');
    expect(typeof res.body.message).toBe('string');
    expect(res.body.message.length).toBeGreaterThan(0);
  });

  it('后台校验失败为 422 VALIDATION_ERROR 信封', async () => {
    const res = await request(app)
      .post('/api/admin/news')
      .set(adminHeader())
      .send({ title: '缺字段' });

    expect(res.status).toBe(422);
    expect(Object.keys(res.body).sort()).toEqual(['code', 'details', 'message']);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    const details = res.body.details as { errors: unknown[] };
    expect(Object.keys(details)).toEqual(['errors']);
    expect(Array.isArray(details.errors)).toBe(true);
    expect(details.errors.every((item) => typeof item === 'string')).toBe(true);
  });
});
