import request from 'supertest';
import app from '../src/app';
import { errorHandler } from '../src/middleware/error';
import { adminHeader, closeDb } from './helpers';

/**
 * 直接覆盖 body-parser 错误（不依赖 Zod）：
 *   - entity.parse.failed → 400 INVALID_JSON
 *   - entity.too.large    → 413 PAYLOAD_TOO_LARGE
 *   - 未携带 type 的历史 JSON 解析错误 / 仅有 413 状态码的错误也要有稳定 code
 * 同时锁定 422 的 details.errors 结构。
 */

function runErrorHandler(err: unknown) {
  const res = {
    statusCode: 0 as number,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  const req = { originalUrl: '/api/messages', method: 'POST' } as never;
  errorHandler(err as never, req, res as never, (() => undefined) as never);
  return res as { statusCode: number; body: Record<string, unknown> };
}

describe('body-parser 错误映射', () => {
  afterAll(closeDb);

  it('entity.parse.failed 稳定映射为 400 INVALID_JSON', () => {
    const err = Object.assign(new SyntaxError('Unexpected token in JSON'), {
      status: 400,
      type: 'entity.parse.failed',
      body: '{"name":',
    });

    const res = runErrorHandler(err);
    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ code: 'INVALID_JSON', message: '请求体不是合法的 JSON' });
    expect(Object.keys(res.body).sort()).toEqual(['code', 'message']);
  });

  it('entity.too.large 稳定映射为 413 PAYLOAD_TOO_LARGE', () => {
    const err = Object.assign(new Error('request entity too large'), {
      status: 413,
      type: 'entity.too.large',
      limit: 10 * 1024 * 1024,
      length: 11 * 1024 * 1024,
    });

    const res = runErrorHandler(err);
    expect(res.statusCode).toBe(413);
    expect(res.body).toEqual({ code: 'PAYLOAD_TOO_LARGE', message: '请求体过大' });
    expect(res.body.details).toBeUndefined();
  });

  it('缺少 type 的历史 JSON 解析错误仍映射为 INVALID_JSON', () => {
    const err = Object.assign(new SyntaxError('bad json'), {
      status: 400,
      body: '{"name":',
    });

    const res = runErrorHandler(err);
    expect(res.statusCode).toBe(400);
    expect(res.body.code).toBe('INVALID_JSON');
  });

  it('只有 413 状态码、没有 type 时也补齐 PAYLOAD_TOO_LARGE', () => {
    const err = Object.assign(new Error('too large'), { status: 413 });

    const res = runErrorHandler(err);
    expect(res.statusCode).toBe(413);
    expect(res.body.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('真实请求：畸形 JSON 返回 400 且响应体含 code', async () => {
    const res = await request(app)
      .post('/api/messages')
      .set('Content-Type', 'application/json')
      .send('{"name":');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ code: 'INVALID_JSON', message: '请求体不是合法的 JSON' });
  });

  it('422 响应的 details.errors 结构稳定（字符串数组）', async () => {
    const res = await request(app).post('/api/admin/news').set(adminHeader()).send({});

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(Object.keys(res.body).sort()).toEqual(['code', 'details', 'message']);

    expect(res.body.details).toBeDefined();
    expect(Object.keys(res.body.details)).toEqual(['errors']);
    expect(Array.isArray(res.body.details.errors)).toBe(true);
    expect(res.body.details.errors.length).toBeGreaterThan(0);
    expect(res.body.details.errors.every((item: unknown) => typeof item === 'string')).toBe(true);
    expect(res.body.message).toBe(res.body.details.errors[0]);
  });
});
