import request from 'supertest';
import app from '../src/app';
import { adminHeader, closeDb } from './helpers';
import { LOGIN_MAX, LOGIN_WINDOW_MS, GLOBAL_MAX, GLOBAL_WINDOW_MS } from '../src/middleware/rateLimit';

/**
 * 登录专属限流挂载 + 后台限流状态页读数一致性
 * 测试配置见 tests/setup.ts：LOGIN_RATE_LIMIT_MAX=3，RATE_LIMIT_MAX=100000
 */

const loginBody = { username: 'ratelimit-probe', password: 'wrong-password' };

/** 发起一次登录请求，可指定 X-Forwarded-For 模拟不同客户端 IP */
function loginAttempt(ip?: string) {
  const req = request(app).post('/api/auth/login');
  if (ip) req.set('X-Forwarded-For', ip);
  return req.send(loginBody);
}

async function fetchStatus() {
  const res = await request(app).get('/api/admin/rate-limit/status').set(adminHeader());
  expect(res.status).toBe(200);
  return res.body.data;
}

describe('登录专属限流与后台限流状态页', () => {
  afterAll(closeDb);

  it('超过阈值后登录接口返回 LOGIN_RATE_LIMIT_EXCEEDED', async () => {
    // 前面的请求正常进入业务逻辑（用户名不存在 → 401），累计计数
    for (let i = 0; i < LOGIN_MAX; i += 1) {
      const res = await loginAttempt('203.0.113.10');
      expect(res.status).toBe(401);
    }

    const blocked = await loginAttempt('203.0.113.10');
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('LOGIN_RATE_LIMIT_EXCEEDED');
    expect(blocked.body.details.limitType).toBe('login');
    expect(blocked.body.details.maxPerWindow).toBe(LOGIN_MAX);
  });

  it('状态页配置与 store 命中数与实际限流器一致', async () => {
    const data = await fetchStatus();

    expect(data.config.login).toEqual({ windowMs: LOGIN_WINDOW_MS, max: LOGIN_MAX });
    expect(data.config.global).toEqual({ windowMs: GLOBAL_WINDOW_MS, max: GLOBAL_MAX });
    // 上一条用例产生了 "203.0.113.10|ratelimit-probe" 的登录限流记录
    expect(data.counts.loginDistinctKeys).toBeGreaterThanOrEqual(1);
    expect(typeof data.counts.globalDistinctKeys).toBe('number');
  });

  it('登录请求不计入全局限流（globalLimiter 的 skip 生效）', async () => {
    const before = await fetchStatus();
    await loginAttempt('198.51.100.7');
    const after = await fetchStatus();

    expect(after.counts.loginDistinctKeys).toBeGreaterThan(before.counts.loginDistinctKeys);
    expect(after.counts.globalDistinctKeys).toBe(before.counts.globalDistinctKeys);
  });
});
