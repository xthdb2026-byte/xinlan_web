import request from 'supertest';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { adminHeader, closeDb } from './helpers';

/**
 * P3-03 补充 CRUD 冒烟：
 *  - 留言：公开提交 → 后台分页列表 → 状态流转 → 删除
 *  - 投递：公开提交 → 后台分页列表 → 状态流转 → 删除
 *  - 产品资料：后台上传记录 CRUD → 公开详情可见性随状态变化
 *  - 新闻：后台分页 + 草稿/已发布在公开侧的可见性过滤
 */

const stamp = Date.now();

describe('P3-03 留言/投递/资料/分页与状态过滤', () => {
  const cleanup = {
    news: [] as number[],
    messages: [] as number[],
    applications: [] as number[],
    documents: [] as number[],
    jobs: [] as number[],
    products: [] as number[],
  };

  afterAll(async () => {
    if (cleanup.documents.length) {
      await prisma.productDocument.deleteMany({ where: { id: { in: cleanup.documents } } });
    }
    if (cleanup.products.length) {
      await prisma.product.deleteMany({ where: { id: { in: cleanup.products } } });
    }
    if (cleanup.applications.length) {
      await prisma.application.deleteMany({ where: { id: { in: cleanup.applications } } });
    }
    if (cleanup.jobs.length) {
      await prisma.job.deleteMany({ where: { id: { in: cleanup.jobs } } });
    }
    if (cleanup.messages.length) {
      await prisma.message.deleteMany({ where: { id: { in: cleanup.messages } } });
    }
    if (cleanup.news.length) {
      await prisma.news.deleteMany({ where: { id: { in: cleanup.news } } });
    }
    await closeDb();
  });

  it('新闻：后台分页稳定，草稿不出现在公开列表/详情', async () => {
    const draftSlug = `p3032-draft-${stamp}`;
    const publishedSlug = `p3032-pub-${stamp}`;
    const base = { summary: '摘要', content: '正文', category: '公司动态' };

    const draft = await request(app)
      .post('/api/admin/news')
      .set(adminHeader())
      .send({ ...base, title: '分页草稿', slug: draftSlug, status: 'draft' });
    expect(draft.status).toBe(201);
    cleanup.news.push(draft.body.data.id);

    const published = await request(app)
      .post('/api/admin/news')
      .set(adminHeader())
      .send({ ...base, title: '分页已发布', slug: publishedSlug, status: 'published' });
    expect(published.status).toBe(201);
    cleanup.news.push(published.body.data.id);

    const page1 = await request(app)
      .get('/api/admin/news?page=1&pageSize=1')
      .set(adminHeader());
    expect(page1.status).toBe(200);
    expect(Object.keys(page1.body.data).sort()).toEqual(['items', 'page', 'pageSize', 'total']);
    expect(page1.body.data.items).toHaveLength(1);
    expect(page1.body.data.total).toBeGreaterThanOrEqual(2);

    const page2 = await request(app)
      .get('/api/admin/news?page=2&pageSize=1')
      .set(adminHeader());
    expect(page2.status).toBe(200);
    expect(page2.body.data.page).toBe(2);
    expect(page2.body.data.items[0].id).not.toBe(page1.body.data.items[0].id);

    expect((await request(app).get(`/api/news/${publishedSlug}`)).status).toBe(200);
    expect((await request(app).get(`/api/news/${draftSlug}`)).status).toBe(404);

    const publicList = await request(app).get('/api/news?page=1&pageSize=50');
    expect(publicList.status).toBe(200);
    const slugs = (publicList.body.data.items as Array<{ slug: string }>).map((n) => n.slug);
    expect(slugs).toContain(publishedSlug);
    expect(slugs).not.toContain(draftSlug);
  });

  it('留言：提交 → 后台分页 → 状态更新 → 删除', async () => {
    const create = await request(app).post('/api/messages').send({
      name: '冒烟访客',
      phone: '13800000001',
      content: `留言冒烟-${stamp}`,
    });
    expect(create.status).toBe(201);
    const id = create.body.data.id as number;
    cleanup.messages.push(id);

    const list = await request(app)
      .get('/api/admin/messages?page=1&pageSize=1')
      .set(adminHeader());
    expect(list.status).toBe(200);
    expect(Object.keys(list.body.data).sort()).toEqual(['items', 'page', 'pageSize', 'total']);
    expect(list.body.data.total).toBeGreaterThanOrEqual(1);

    const updated = await request(app)
      .put(`/api/admin/messages/${id}/status`)
      .set(adminHeader())
      .send({ status: 'read' });
    expect(updated.status).toBe(200);
    expect(updated.body.data.status).toBe('read');

    const invalid = await request(app)
      .put(`/api/admin/messages/${id}/status`)
      .set(adminHeader())
      .send({ status: 'archived' });
    expect(invalid.status).toBe(422);
    expect(invalid.body.code).toBe('VALIDATION_ERROR');

    const removed = await request(app)
      .delete(`/api/admin/messages/${id}`)
      .set(adminHeader());
    expect(removed.status).toBe(200);
    expect(await prisma.message.count({ where: { id } })).toBe(0);
  });

  it('投递：提交 → 后台分页 → 状态更新 → 删除', async () => {
    const job = await prisma.job.create({
      data: {
        title: `冒烟职位-${stamp}`,
        department: '研发部',
        location: '长沙',
        type: 'full-time',
        description: '描述',
        requirements: '要求',
        status: 'open',
      },
    });
    cleanup.jobs.push(job.id);

    const create = await request(app).post('/api/applications').send({
      jobId: job.id,
      name: '冒烟候选人',
      phone: '13800000002',
      email: 'candidate@example.com',
    });
    expect(create.status).toBe(201);
    const id = create.body.data.id as number;
    cleanup.applications.push(id);

    const list = await request(app)
      .get('/api/admin/applications?page=1&pageSize=1')
      .set(adminHeader());
    expect(list.status).toBe(200);
    expect(Object.keys(list.body.data).sort()).toEqual(['items', 'page', 'pageSize', 'total']);
    expect(list.body.data.total).toBeGreaterThanOrEqual(1);

    const updated = await request(app)
      .put(`/api/admin/applications/${id}/status`)
      .set(adminHeader())
      .send({ status: 'accepted' });
    expect(updated.status).toBe(200);
    expect(updated.body.data.status).toBe('accepted');

    const invalid = await request(app)
      .put(`/api/admin/applications/${id}/status`)
      .set(adminHeader())
      .send({ status: 'hired' });
    expect(invalid.status).toBe(422);

    const removed = await request(app)
      .delete(`/api/admin/applications/${id}`)
      .set(adminHeader());
    expect(removed.status).toBe(200);
    expect(await prisma.application.count({ where: { id } })).toBe(0);
  });

  it('产品资料：后台 CRUD + 分页筛选，公开可见性跟随状态', async () => {
    const product = await prisma.product.create({
      data: {
        name: `资料冒烟产品-${stamp}`,
        slug: `p3032-doc-${stamp}`,
        category: '智能车辆管理',
        description: '描述',
        features: '[]',
        images: '[]',
        status: 'active',
      },
    });
    cleanup.products.push(product.id);

    const create = await request(app)
      .post('/api/admin/product-documents')
      .set(adminHeader())
      .send({
        productId: product.id,
        title: '冒烟资料',
        fileName: 'smoke.pdf',
        fileUrl: `/uploads/2026/08/smoke-${stamp}.pdf`,
        fileType: 'application/pdf',
        fileSize: 1024,
        sortOrder: 1,
        status: 'active',
      });
    expect(create.status).toBe(201);
    const docId = create.body.data.id as number;
    cleanup.documents.push(docId);

    const list = await request(app)
      .get(`/api/admin/product-documents?productId=${product.id}&page=1&pageSize=1`)
      .set(adminHeader());
    expect(list.status).toBe(200);
    expect(Object.keys(list.body.data).sort()).toEqual(['items', 'pagination']);
    expect(list.body.data.pagination).toMatchObject({ page: 1, pageSize: 1 });
    expect(list.body.data.items).toHaveLength(1);
    expect(list.body.data.items[0].product.id).toBe(product.id);

    const publicDetail = await request(app).get(`/api/products/${product.slug}`);
    expect(publicDetail.status).toBe(200);
    expect(
      (publicDetail.body.data.documents as Array<{ id: number }>).some((d) => d.id === docId),
    ).toBe(true);

    const offline = await request(app)
      .put(`/api/admin/product-documents/${docId}`)
      .set(adminHeader())
      .send({
        productId: product.id,
        title: '冒烟资料',
        fileName: 'smoke.pdf',
        fileUrl: `/uploads/2026/08/smoke-${stamp}.pdf`,
        fileType: 'application/pdf',
        fileSize: 1024,
        sortOrder: 1,
        status: 'inactive',
      });
    expect(offline.status).toBe(200);

    const afterOffline = await request(app).get(`/api/products/${product.slug}`);
    expect(
      (afterOffline.body.data.documents as Array<{ id: number }>).some((d) => d.id === docId),
    ).toBe(false);

    const removed = await request(app)
      .delete(`/api/admin/product-documents/${docId}`)
      .set(adminHeader());
    expect(removed.status).toBe(200);
    expect(await prisma.productDocument.count({ where: { id: docId } })).toBe(0);
  });
});
