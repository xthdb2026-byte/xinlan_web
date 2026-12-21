import request from 'supertest';
import app from '../src/app';
import { adminHeader, closeDb } from './helpers';

/**
 * 统一错误语义：
 *   - JSON 语法错误 → 400 INVALID_JSON
 *   - 公开列表非法查询参数 → 400 INVALID_QUERY
 *   - 文件/请求体过大 → 413 PAYLOAD_TOO_LARGE
 */

describe('错误语义统一', () => {
  afterAll(closeDb);

  it('JSON 语法错误返回 400 INVALID_JSON（而非 500）', async () => {
    const res = await request(app)
      .post('/api/messages')
      .set('Content-Type', 'application/json')
      .send('{"name":');

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_JSON');
  });

  it('公开列表非法查询参数返回 400 INVALID_QUERY', async () => {
    const res = await request(app).get('/api/news?page=abc');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_QUERY');
  });

  it('上传文件超过图片上限返回 413 PAYLOAD_TOO_LARGE', async () => {
    const oversized = Buffer.alloc(6 * 1024 * 1024, 1);
    const res = await request(app)
      .post('/api/admin/media/upload')
      .set(adminHeader())
      .attach('file', oversized, { filename: 'oversized.png', contentType: 'image/png' });

    expect(res.status).toBe(413);
    expect(res.body.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('JSON 请求体超过上限返回 413 PAYLOAD_TOO_LARGE', async () => {
    const body = JSON.stringify({
      name: '张三',
      phone: '13800000000',
      content: 'x'.repeat(10 * 1024 * 1024 + 1024),
    });
    const res = await request(app)
      .post('/api/messages')
      .set('Content-Type', 'application/json')
      .send(body);

    expect(res.status).toBe(413);
    expect(res.body.code).toBe('PAYLOAD_TOO_LARGE');
  });
});
