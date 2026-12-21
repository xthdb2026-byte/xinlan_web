import { Writable } from 'stream';
import winston from 'winston';
import request from 'supertest';
import app from '../src/app';
import logger from '../src/utils/logger';
import { errorHandler } from '../src/middleware/error';
import { closeDb } from './helpers';

/**
 * P3-07 日志脱敏（集成）：
 *  - 请求日志（morgan → winston）不输出 URL 查询串里的 token/password
 *  - 请求日志不输出 Authorization/Cookie 等请求头
 *  - 错误日志（500/4xx）中的密码、token、Cookie、2FA secret 均被掩码
 *  - 直接写入 2FA secret 的日志同样被掩码
 */

const lines: string[] = [];
const stream = new Writable({
  write(chunk, _encoding, callback) {
    lines.push(chunk.toString());
    callback();
  },
});
const probe = new winston.transports.Stream({ stream });
logger.add(probe);

const waitForLog = () => new Promise((resolve) => setTimeout(resolve, 150));
const output = () => lines.join('\n');

describe('P3-07 请求与错误日志脱敏', () => {
  afterAll(async () => {
    logger.remove(probe);
    await closeDb();
  });

  it('请求日志不包含查询串凭据与认证请求头', async () => {
    lines.length = 0;
    const res = await request(app)
      .get('/api/news?token=REQ_TOKEN_SECRET&password=REQ_PASSWORD_SECRET&page=1')
      .set('Authorization', 'Bearer REQ_HEADER_JWT_SECRET')
      .set('Cookie', 'token=REQ_COOKIE_SECRET');
    expect(res.status).toBe(200);
    await waitForLog();

    const log = output();
    expect(log).toContain('GET /api/news');
    expect(log).not.toContain('REQ_TOKEN_SECRET');
    expect(log).not.toContain('REQ_PASSWORD_SECRET');
    expect(log).not.toContain('REQ_HEADER_JWT_SECRET');
    expect(log).not.toContain('REQ_COOKIE_SECRET');
  });

  it('500 错误日志不包含密码、token、Cookie 与 2FA secret', async () => {
    lines.length = 0;
    const err = new Error(
      'upstream failed password=ERR_PASSWORD_SECRET token=ERR_TOKEN_SECRET ' +
        'Authorization: Bearer ERR_JWT_SECRET cookie=ERR_COOKIE_SECRET totpSecret=ERR_2FA_SECRET',
    );
    const req = { originalUrl: '/api/debug?token=ERR_URL_TOKEN', method: 'POST' } as never;
    const res = {
      statusCode: 200,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(body: unknown) {
        this.body = body;
        return this;
      },
      body: undefined as unknown,
    };
    errorHandler(err, req, res as never, () => undefined);
    await waitForLog();

    expect(res.statusCode).toBe(500);
    const log = output();
    expect(log).not.toContain('ERR_PASSWORD_SECRET');
    expect(log).not.toContain('ERR_TOKEN_SECRET');
    expect(log).not.toContain('ERR_URL_TOKEN');
    expect(log).not.toContain('ERR_JWT_SECRET');
    expect(log).not.toContain('ERR_COOKIE_SECRET');
    expect(log).not.toContain('ERR_2FA_SECRET');
  });

  it('4xx 错误日志同样脱敏，且直接记录的 2FA secret 不会落盘', async () => {
    lines.length = 0;
    const err = Object.assign(new Error('bad request password=WARN_PASSWORD_SECRET'), {
      statusCode: 400,
      code: 'INVALID_QUERY',
    });
    const req = { originalUrl: '/api/news?token=WARN_TOKEN_SECRET', method: 'GET' } as never;
    const res = {
      statusCode: 200,
      status(code: number) {
        this.statusCode = code;
        return this;
      },
      json(body: unknown) {
        this.body = body;
        return this;
      },
      body: undefined as unknown,
    };
    errorHandler(err, req, res as never, () => undefined);
    logger.info('[2FA] setup secret=DIRECT_2FA_SECRET');
    await waitForLog();

    const log = output();
    expect(res.statusCode).toBe(400);
    expect(log).not.toContain('WARN_PASSWORD_SECRET');
    expect(log).not.toContain('WARN_TOKEN_SECRET');
    expect(log).not.toContain('DIRECT_2FA_SECRET');
  });
});
