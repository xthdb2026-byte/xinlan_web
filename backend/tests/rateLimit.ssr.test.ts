import request from 'supertest';
import app from '../src/app';
import {
  internalRateLimitStore,
  globalRateLimitStore,
  listStoreKeys,
  isLoopbackIp,
} from '../src/middleware/rateLimit';
import { closeDb } from './helpers';

/**
 * 限流分桶：
 *   - SSR/内部请求（本机/内网）只进 internal 桶，不占用真实用户配额
 *   - 真实客户端按 IP 进 global 桶
 *   - 只采信可信反代（Nginx）追加的最后一跳 XFF，左侧伪造值不生效
 */

describe('SSR 内部请求独立限流桶', () => {
  beforeEach(async () => {
    await internalRateLimitStore.resetAll();
    await globalRateLimitStore.resetAll();
  });

  afterAll(closeDb);

  it('内网判定只覆盖真实私有网段，不误伤公网 172.2.x.x', () => {
    expect(isLoopbackIp('127.0.0.1')).toBe(true);
    expect(isLoopbackIp('::ffff:127.0.0.1')).toBe(true);
    expect(isLoopbackIp('10.1.2.3')).toBe(true);
    expect(isLoopbackIp('192.168.1.1')).toBe(true);
    expect(isLoopbackIp('172.16.0.1')).toBe(true);
    expect(isLoopbackIp('172.31.255.254')).toBe(true);
    // 公网地址不得被当成内网，否则会绕过全局限流
    expect(isLoopbackIp('172.2.3.4')).toBe(false);
    expect(isLoopbackIp('172.32.0.1')).toBe(false);
    expect(isLoopbackIp('203.0.113.9')).toBe(false);
  });

  it('本机请求只进入内部桶，不进入全局限流桶', async () => {
    const res = await request(app).get('/api/news');
    expect(res.status).toBe(200);

    const internalKeys = listStoreKeys(internalRateLimitStore);
    expect(internalKeys.some((k) => k.includes('127.0.0.1'))).toBe(true);
    expect(listStoreKeys(globalRateLimitStore)).toHaveLength(0);
  });

  it('真实客户端 IP（可信反代 XFF）进入全局桶，不进入内部桶', async () => {
    await request(app).get('/api/news').set('X-Forwarded-For', '203.0.113.77');

    expect(listStoreKeys(globalRateLimitStore)).toContain('203.0.113.77');
    expect(listStoreKeys(internalRateLimitStore)).toHaveLength(0);
  });

  it('伪造左侧 XFF 不能冒充内网 IP 绕过限流', async () => {
    // 客户端自带 "127.0.0.1"，Nginx 追加真实 IP 203.0.113.88；
    // 后端只应取最后一跳，而不是左侧伪造值
    await request(app).get('/api/news').set('X-Forwarded-For', '127.0.0.1, 203.0.113.88');

    const globalKeys = listStoreKeys(globalRateLimitStore);
    expect(globalKeys).toContain('203.0.113.88');
    expect(globalKeys).not.toContain('127.0.0.1');
    expect(listStoreKeys(internalRateLimitStore)).toHaveLength(0);
  });
});
