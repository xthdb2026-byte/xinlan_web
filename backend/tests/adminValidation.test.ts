import request from 'supertest';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { adminHeader, closeDb } from './helpers';

/**
 * 后台校验语义：
 *   - 留言/投递状态只接受枚举值，非法值返回 422 且不落库
 *   - 后台 Zod 校验失败统一 422 VALIDATION_ERROR（不是 500 + code:"ERROR"）
 */

describe('后台状态枚举与校验错误语义', () => {
  let messageId = 0;
  let applicationId = 0;

  beforeAll(async () => {
    const message = await prisma.message.create({
      data: { name: '测试留言', phone: '13800000000', content: '内容', status: 'pending' },
    });
    messageId = message.id;

    const application = await prisma.application.create({
      data: { jobId: 987654, name: '测试投递', phone: '13900000000', status: 'pending' },
    });
    applicationId = application.id;
  });

  afterAll(async () => {
    await prisma.message.deleteMany({ where: { id: messageId } });
    await prisma.application.deleteMany({ where: { id: applicationId } });
    await closeDb();
  });

  it('留言状态非法值返回 422 且不写入数据库', async () => {
    const res = await request(app)
      .put(`/api/admin/messages/${messageId}/status`)
      .set(adminHeader())
      .send({ status: 'hacked' });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');

    const row = await prisma.message.findUnique({ where: { id: messageId } });
    expect(row?.status).toBe('pending');
  });

  it('留言状态合法值可更新', async () => {
    const res = await request(app)
      .put(`/api/admin/messages/${messageId}/status`)
      .set(adminHeader())
      .send({ status: 'read' });

    expect(res.status).toBe(200);
    const row = await prisma.message.findUnique({ where: { id: messageId } });
    expect(row?.status).toBe('read');
  });

  it('投递状态非法值返回 422 且不写入数据库', async () => {
    const res = await request(app)
      .put(`/api/admin/applications/${applicationId}/status`)
      .set(adminHeader())
      .send({ status: 'done' });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');

    const row = await prisma.application.findUnique({ where: { id: applicationId } });
    expect(row?.status).toBe('pending');
  });

  it('投递状态合法值可更新', async () => {
    const res = await request(app)
      .put(`/api/admin/applications/${applicationId}/status`)
      .set(adminHeader())
      .send({ status: 'reviewed' });

    expect(res.status).toBe(200);
    const row = await prisma.application.findUnique({ where: { id: applicationId } });
    expect(row?.status).toBe('reviewed');
  });

  it('后台新建新闻缺字段返回 422 VALIDATION_ERROR', async () => {
    const res = await request(app)
      .post('/api/admin/news')
      .set(adminHeader())
      .send({ title: '只有标题' });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(res.body.message).toBeTruthy();
  });
});
