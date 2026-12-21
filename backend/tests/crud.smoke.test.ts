import request from 'supertest';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { adminHeader, closeDb } from './helpers';

/**
 * P3-03 CRUD 冒烟：新闻 / 产品 / 解决方案 / 职位 / 页脚链接
 * 每条链路都验证「新增 → 修改 → 公开可读 → 删除 → 公开不可读」。
 */

const stamp = Date.now();
const slug = (name: string) => `p303-${name}-${stamp}`;

const created: { news?: number; product?: number; solution?: number; job?: number; link?: number } = {};

describe('P3-03 主要资源 CRUD 冒烟', () => {
  afterAll(async () => {
    if (created.news) await prisma.news.deleteMany({ where: { id: created.news } });
    if (created.product) {
      await prisma.productView.deleteMany({ where: { productId: created.product } });
      await prisma.product.deleteMany({ where: { id: created.product } });
    }
    if (created.solution) await prisma.solution.deleteMany({ where: { id: created.solution } });
    if (created.job) await prisma.job.deleteMany({ where: { id: created.job } });
    if (created.link) await prisma.footerLink.deleteMany({ where: { id: created.link } });
    await closeDb();
  });

  it('新闻：新增 → 修改 → 公开详情 → 删除', async () => {
    const newsSlug = slug('news');
    const create = await request(app)
      .post('/api/admin/news')
      .set(adminHeader())
      .send({
        title: 'CRUD 新闻',
        slug: newsSlug,
        summary: '摘要',
        content: '正文',
        category: '公司动态',
        status: 'published',
      });
    expect(create.status).toBe(201);
    created.news = create.body.data.id;

    const update = await request(app)
      .put(`/api/admin/news/${created.news}`)
      .set(adminHeader())
      .send({
        title: 'CRUD 新闻已更新',
        slug: newsSlug,
        summary: '摘要',
        content: '正文',
        category: '公司动态',
        status: 'published',
      });
    expect(update.status).toBe(200);

    const detail = await request(app).get(`/api/news/${newsSlug}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.title).toBe('CRUD 新闻已更新');

    const remove = await request(app).delete(`/api/admin/news/${created.news}`).set(adminHeader());
    expect(remove.status).toBe(200);
    expect((await request(app).get(`/api/news/${newsSlug}`)).status).toBe(404);
    created.news = undefined;
  });

  it('产品：新增 → 修改 → 公开详情 → 删除', async () => {
    const productSlug = slug('product');
    const create = await request(app)
      .post('/api/admin/products')
      .set(adminHeader())
      .send({
        name: 'CRUD 产品',
        slug: productSlug,
        category: '智能车辆管理',
        description: '描述',
        status: 'active',
      });
    expect(create.status).toBe(201);
    created.product = create.body.data.id;

    const update = await request(app)
      .put(`/api/admin/products/${created.product}`)
      .set(adminHeader())
      .send({
        name: 'CRUD 产品已更新',
        slug: productSlug,
        category: '智能车辆管理',
        description: '描述',
        status: 'active',
      });
    expect(update.status).toBe(200);

    const detail = await request(app).get(`/api/products/${productSlug}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.name).toBe('CRUD 产品已更新');

    const remove = await request(app).delete(`/api/admin/products/${created.product}`).set(adminHeader());
    expect(remove.status).toBe(200);
    expect((await request(app).get(`/api/products/${productSlug}`)).status).toBe(404);
    created.product = undefined;
  });

  it('解决方案：新增 → 修改 → 公开详情 → 删除', async () => {
    const solutionSlug = slug('solution');
    const create = await request(app)
      .post('/api/admin/solutions')
      .set(adminHeader())
      .send({
        title: 'CRUD 方案',
        slug: solutionSlug,
        industry: '政务',
        content: '正文',
        status: 'active',
      });
    expect(create.status).toBe(201);
    created.solution = create.body.data.id;

    const update = await request(app)
      .put(`/api/admin/solutions/${created.solution}`)
      .set(adminHeader())
      .send({
        title: 'CRUD 方案已更新',
        slug: solutionSlug,
        industry: '政务',
        content: '正文',
        status: 'active',
      });
    expect(update.status).toBe(200);

    const detail = await request(app).get(`/api/solutions/${solutionSlug}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.title).toBe('CRUD 方案已更新');

    const remove = await request(app)
      .delete(`/api/admin/solutions/${created.solution}`)
      .set(adminHeader());
    expect(remove.status).toBe(200);
    expect((await request(app).get(`/api/solutions/${solutionSlug}`)).status).toBe(404);
    created.solution = undefined;
  });

  it('职位：新增 → 修改 → 公开详情 → 删除', async () => {
    const create = await request(app)
      .post('/api/admin/jobs')
      .set(adminHeader())
      .send({
        title: 'CRUD 职位',
        department: '研发部',
        location: '长沙',
        type: 'full-time',
        description: '职位描述',
        requirements: '任职要求',
        status: 'open',
      });
    expect(create.status).toBe(201);
    created.job = create.body.data.id;

    const update = await request(app)
      .put(`/api/admin/jobs/${created.job}`)
      .set(adminHeader())
      .send({
        title: 'CRUD 职位已更新',
        department: '研发部',
        location: '长沙',
        type: 'full-time',
        description: '职位描述',
        requirements: '任职要求',
        status: 'open',
      });
    expect(update.status).toBe(200);

    const detail = await request(app).get(`/api/jobs/${created.job}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.title).toBe('CRUD 职位已更新');

    const remove = await request(app).delete(`/api/admin/jobs/${created.job}`).set(adminHeader());
    expect(remove.status).toBe(200);
    expect((await request(app).get(`/api/jobs/${created.job}`)).status).toBe(404);
    created.job = undefined;
  });

  it('页脚链接：新增 → 修改 → 公开可见 → 删除', async () => {
    const create = await request(app)
      .post('/api/admin/footer/links')
      .set(adminHeader())
      .send({ group: 'info', label: `CRUD 链接 ${stamp}`, href: 'https://example.com/crud' });
    expect(create.status).toBe(201);
    created.link = create.body.data.id;

    const update = await request(app)
      .put(`/api/admin/footer/links/${created.link}`)
      .set(adminHeader())
      .send({ label: `CRUD 链接已更新 ${stamp}` });
    expect(update.status).toBe(200);

    const publicFooter = await request(app).get('/api/footer');
    const labels = (publicFooter.body.data.links as Array<{ label: string }>).map((l) => l.label);
    expect(labels).toContain(`CRUD 链接已更新 ${stamp}`);

    const remove = await request(app)
      .delete(`/api/admin/footer/links/${created.link}`)
      .set(adminHeader());
    expect(remove.status).toBe(200);

    const after = await request(app).get('/api/footer');
    const afterLabels = (after.body.data.links as Array<{ label: string }>).map((l) => l.label);
    expect(afterLabels).not.toContain(`CRUD 链接已更新 ${stamp}`);
    created.link = undefined;
  });
});
