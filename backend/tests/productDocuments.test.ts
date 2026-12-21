import request from 'supertest';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { MAX_DOCUMENT_UPLOAD_BYTES } from '../src/config/limits';
import { adminHeader, editorHeader, closeDb } from './helpers';

/**
 * 产品资料公开契约 + 权限：
 *  - 详情内联 documents，仅返回 active、URL 安全的资料，按 sortOrder 升序
 *  - 未上架产品详情 404
 *  - 后台资料接口：访客 401、editor 只读、admin 可写；上传上限仍为 50MB
 */

const stamp = Date.now();
const publicSlug = `pdoc-public-${stamp}`;
const draftSlug = `pdoc-draft-${stamp}`;
const adminSlug = `pdoc-admin-${stamp}`;
const createdProductIds: number[] = [];

describe('产品资料公开与权限', () => {
  let publicProductId = 0;

  beforeAll(async () => {
    const publicProduct = await prisma.product.create({
      data: {
        name: '资料公开产品',
        slug: publicSlug,
        category: '智能车辆管理',
        description: '描述',
        features: '[]',
        images: '[]',
        status: 'active',
      },
    });
    publicProductId = publicProduct.id;
    createdProductIds.push(publicProduct.id);

    const draftProduct = await prisma.product.create({
      data: {
        name: '资料草稿产品',
        slug: draftSlug,
        category: '智能车辆管理',
        description: '描述',
        features: '[]',
        images: '[]',
        status: 'draft',
      },
    });
    createdProductIds.push(draftProduct.id);

    const adminProduct = await prisma.product.create({
      data: {
        name: '资料后台产品',
        slug: adminSlug,
        category: '智能车辆管理',
        description: '描述',
        features: '[]',
        images: '[]',
        status: 'active',
      },
    });
    createdProductIds.push(adminProduct.id);

    const doc = (data: {
      title: string;
      sortOrder: number;
      status?: string;
      fileUrl?: string;
    }) => ({
      productId: publicProduct.id,
      title: data.title,
      fileName: `${data.title}.pdf`,
      fileUrl: data.fileUrl ?? `/uploads/2026/08/${data.title}.pdf`,
      fileType: 'application/pdf',
      fileSize: 1024,
      category: 'manual',
      version: 'V1.0',
      sortOrder: data.sortOrder,
      status: data.status ?? 'active',
    });

    await prisma.productDocument.createMany({
      data: [
        doc({ title: '排序靠后', sortOrder: 2 }),
        doc({ title: '排序靠前', sortOrder: 1 }),
        doc({ title: '已下架资料', sortOrder: 0, status: 'inactive' }),
        doc({ title: '本地路径资料', sortOrder: 0, fileUrl: '/var/lib/xinlan/prod.db' }),
        doc({ title: '路径穿越资料', sortOrder: 0, fileUrl: '/uploads/../etc/passwd' }),
        doc({ title: '外链资料', sortOrder: 3, fileUrl: 'https://example.com/manual.pdf' }),
      ],
    });
    await prisma.productDocument.create({
      data: {
        productId: draftProduct.id,
        title: '草稿产品资料',
        fileName: 'draft.pdf',
        fileUrl: '/uploads/2026/08/draft.pdf',
        fileType: 'application/pdf',
        fileSize: 100,
        status: 'active',
      },
    });
  });

  afterAll(async () => {
    await prisma.productDocument.deleteMany({
      where: { productId: { in: createdProductIds } },
    });
    await prisma.product.deleteMany({ where: { id: { in: createdProductIds } } });
    await closeDb();
  });

  it('详情只返回 active 且 URL 安全的资料，按 sortOrder 升序', async () => {
    const res = await request(app).get(`/api/products/${publicSlug}`);
    expect(res.status).toBe(200);
    expect(res.body.code).toBe('OK');

    const documents = res.body.data.documents as Array<Record<string, unknown>>;
    expect(documents.map((d) => d.title)).toEqual(['排序靠前', '排序靠后', '外链资料']);

    expect(Object.keys(documents[0]).sort()).toEqual([
      'category',
      'fileName',
      'fileSize',
      'fileType',
      'fileUrl',
      'id',
      'sortOrder',
      'title',
      'version',
    ]);

    const serialized = JSON.stringify(documents);
    expect(serialized).not.toContain('/var/lib/xinlan');
    expect(serialized).not.toContain('productId');
    expect(serialized).not.toContain('downloadCount');
    expect(serialized).not.toContain('inactive');
  });

  it('未上架产品详情 404，资料不可通过其他路径公开读取', async () => {
    const detail = await request(app).get(`/api/products/${draftSlug}`);
    expect(detail.status).toBe(404);

    const list = await request(app).get('/api/products');
    expect(list.status).toBe(200);
    expect((list.body.data as Array<{ slug: string }>).some((p) => p.slug === draftSlug)).toBe(false);
  });

  it('后台资料接口权限：访客 401、editor 只读、admin 可写', async () => {
    expect((await request(app).get('/api/admin/product-documents')).status).toBe(401);

    const editorList = await request(app)
      .get('/api/admin/product-documents')
      .set(editorHeader());
    expect(editorList.status).toBe(200);

    const editorCreate = await request(app)
      .post('/api/admin/product-documents')
      .set(editorHeader())
      .send({
        productId: publicProductId,
        title: 'editor 越权',
        fileName: 'x.pdf',
        fileUrl: '/uploads/x.pdf',
      });
    expect(editorCreate.status).toBe(403);

    const adminCreate = await request(app)
      .post('/api/admin/product-documents')
      .set(adminHeader())
      .send({
        productId: publicProductId,
        title: '后台新增资料',
        fileName: 'admin.pdf',
        fileUrl: '/uploads/2026/08/admin.pdf',
        fileType: 'application/pdf',
        fileSize: 2048,
        status: 'active',
        sortOrder: 9,
      });
    expect(adminCreate.status).toBe(201);
    const docId = adminCreate.body.data.id as number;

    const publicAfterCreate = await request(app).get(`/api/products/${publicSlug}`);
    expect(
      (publicAfterCreate.body.data.documents as Array<{ id: number }>).some((d) => d.id === docId),
    ).toBe(true);

    const update = await request(app)
      .put(`/api/admin/product-documents/${docId}`)
      .set(adminHeader())
      .send({
        productId: publicProductId,
        title: '后台新增资料',
        fileName: 'admin.pdf',
        fileUrl: '/uploads/2026/08/admin.pdf',
        fileType: 'application/pdf',
        fileSize: 2048,
        status: 'inactive',
        sortOrder: 9,
      });
    expect(update.status).toBe(200);
    expect(update.body.data.status).toBe('inactive');

    const publicAfterUpdate = await request(app).get(`/api/products/${publicSlug}`);
    expect(
      (publicAfterUpdate.body.data.documents as Array<{ id: number }>).some((d) => d.id === docId),
    ).toBe(false);

    const remove = await request(app)
      .delete(`/api/admin/product-documents/${docId}`)
      .set(adminHeader());
    expect(remove.status).toBe(200);
  });

  it('资料上传仍限制为 50MB，且上传接口仅管理员可用', async () => {
    expect(MAX_DOCUMENT_UPLOAD_BYTES).toBe(50 * 1024 * 1024);

    const visitorUpload = await request(app).post('/api/admin/product-documents/upload');
    expect(visitorUpload.status).toBe(401);
  });
});
