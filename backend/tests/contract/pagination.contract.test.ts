import request from 'supertest';
import app from '../../src/app';
import { prisma } from '../../src/lib/prisma';
import { adminHeader, closeDb } from '../helpers';

/**
 * 分页契约：两种形态并存，测试锁定各自形状
 *   嵌套（公开列表 paginate()）：data = { items, pagination: { total, page, pageSize, totalPages } }
 *   平铺（后台管理列表 success({ items, total, page, pageSize })）：data = { items, total, page, pageSize }
 */

const stamp = Date.now();
const slugs = [1, 2, 3].map((n) => `contract-page-${stamp}-${n}`);

const NEWS_LIST_ITEM_KEYS = [
  'category',
  'coverImage',
  'id',
  'publishedAt',
  'slug',
  'summary',
  'tags',
  'title',
  'viewCount',
].sort();

// 后台列表为精简字段（见 admin.ts GET /admin/news 的 select），删字段必须让测试失败
const NEWS_ADMIN_ITEM_KEYS = [
  'category',
  'createdAt',
  'id',
  'publishedAt',
  'slug',
  'status',
  'title',
  'viewCount',
].sort();

describe('分页响应契约', () => {
  beforeAll(async () => {
    for (const slug of slugs) {
      await prisma.news.create({
        data: {
          title: `分页契约新闻 ${slug}`,
          slug,
          summary: '摘要',
          content: '正文',
          status: 'published',
          publishedAt: new Date(),
        },
      });
    }
  });

  afterAll(async () => {
    await prisma.news.deleteMany({ where: { slug: { in: slugs } } });
    await closeDb();
  });

  it('公开列表使用嵌套分页 data.items + data.pagination', async () => {
    const res = await request(app).get('/api/news?page=1&pageSize=2');

    expect(res.status).toBe(200);
    expect(res.body.code).toBe('OK');
    expect(Object.keys(res.body.data).sort()).toEqual(['items', 'pagination']);

    const { items, pagination } = res.body.data;
    expect(Array.isArray(items)).toBe(true);
    expect(items).toHaveLength(2);
    expect(Object.keys(items[0]).sort()).toEqual(NEWS_LIST_ITEM_KEYS);
    expect(typeof items[0].title).toBe('string');
    expect(typeof items[0].slug).toBe('string');

    expect(Object.keys(pagination).sort()).toEqual(['page', 'pageSize', 'total', 'totalPages']);
    expect(pagination.page).toBe(1);
    expect(pagination.pageSize).toBe(2);
    expect(typeof pagination.total).toBe('number');
    expect(pagination.total).toBeGreaterThanOrEqual(3);
    expect(pagination.totalPages).toBe(Math.ceil(pagination.total / 2));
  });

  it('后台列表使用平铺分页 data.items/total/page/pageSize', async () => {
    const res = await request(app)
      .get('/api/admin/news?page=1&pageSize=2')
      .set(adminHeader());

    expect(res.status).toBe(200);
    expect(res.body.code).toBe('OK');
    // 平铺形态不允许出现 pagination 嵌套
    expect(Object.keys(res.body.data).sort()).toEqual(['items', 'page', 'pageSize', 'total']);

    const { items, total, page, pageSize } = res.body.data;
    expect(Array.isArray(items)).toBe(true);
    expect(items).toHaveLength(2);
    expect(page).toBe(1);
    expect(pageSize).toBe(2);
    expect(typeof total).toBe('number');
    expect(total).toBeGreaterThanOrEqual(3);
    // 后台返回完整模型字段，字段被删同样会失败
    expect(Object.keys(items[0]).sort()).toEqual(NEWS_ADMIN_ITEM_KEYS);
  });
});
