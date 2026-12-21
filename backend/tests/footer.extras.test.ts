import request from 'supertest';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { adminHeader, closeDb } from './helpers';

/**
 * footer extras 兼容性：
 *  - 公开 GET 必须把库中的 JSON 字符串解析为对象
 *  - 保存时同时接受对象与 JSON 字符串，非法字符串返回 422
 */

const base = {
  companyName: '湖南新蓝恒成信息技术有限公司',
  address: '湖南省长沙市岳麓区',
  phone: '0731-88888888',
  email: 'contact@xinlanhengcheng.com',
  copyrightText: '湖南新蓝恒成信息技术有限公司 版权所有',
};

describe('footer extras 读写兼容', () => {
  beforeAll(async () => {
    await prisma.footerContact.deleteMany({ where: { version: 1 } });
    await prisma.footerContact.create({
      data: { version: 1, ...base, extras: JSON.stringify({ wechat: 'xinlan', hotline: '400-000-0000' }) },
    });
  });

  afterAll(async () => {
    await prisma.footerContact.deleteMany({ where: { version: 1 } });
    await closeDb();
  });

  it('公开接口把 extras 字符串解析为对象', async () => {
    const res = await request(app).get('/api/footer');
    expect(res.status).toBe(200);
    expect(res.body.data.contact.extras).toEqual({
      wechat: 'xinlan',
      hotline: '400-000-0000',
    });
  });

  it('保存对象与 JSON 字符串都成功，响应统一为对象', async () => {
    const asObject = await request(app)
      .put('/api/admin/footer/contact')
      .set(adminHeader())
      .send({ ...base, extras: { wechat: 'object' } });
    expect(asObject.status).toBe(200);
    expect(asObject.body.data.extras).toEqual({ wechat: 'object' });

    const asString = await request(app)
      .put('/api/admin/footer/contact')
      .set(adminHeader())
      .send({ ...base, extras: JSON.stringify({ wechat: 'string', qq: '123456' }) });
    expect(asString.status).toBe(200);
    expect(asString.body.data.extras).toEqual({ wechat: 'string', qq: '123456' });

    const stored = await prisma.footerContact.findFirstOrThrow({ where: { version: 1 } });
    expect(typeof stored.extras).toBe('string');
    expect(JSON.parse(stored.extras as string)).toEqual({ wechat: 'string', qq: '123456' });
  });

  it('非法 extras 返回 422，不会落库', async () => {
    const invalid = await request(app)
      .put('/api/admin/footer/contact')
      .set(adminHeader())
      .send({ ...base, extras: '{not-json' });
    expect(invalid.status).toBe(422);
    expect(invalid.body.code).toBe('VALIDATION_ERROR');

    const arrayString = await request(app)
      .put('/api/admin/footer/contact')
      .set(adminHeader())
      .send({ ...base, extras: '[1,2,3]' });
    expect(arrayString.status).toBe(422);

    const stored = await prisma.footerContact.findFirstOrThrow({ where: { version: 1 } });
    expect(JSON.parse(stored.extras as string)).toEqual({ wechat: 'string', qq: '123456' });
  });

  it('extras 传 null 时清空', async () => {
    const res = await request(app)
      .put('/api/admin/footer/contact')
      .set(adminHeader())
      .send({ ...base, extras: null });
    expect(res.status).toBe(200);
    expect(res.body.data.extras).toBeNull();

    const publicRes = await request(app).get('/api/footer');
    expect(publicRes.body.data.contact.extras).toBeNull();
  });
});
