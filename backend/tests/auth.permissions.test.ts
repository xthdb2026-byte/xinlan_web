import request from 'supertest';
import bcrypt from 'bcryptjs';
import { authenticator } from 'otplib';
import app from '../src/app';
import { prisma } from '../src/lib/prisma';
import { loginRateLimitStore } from '../src/middleware/rateLimit';
import { adminHeader, editorHeader, userHeader, closeDb } from './helpers';

/**
 * P3-02 认证与权限：
 *   ① 访客 / editor / admin 权限矩阵
 *   ② 2FA 完整流程（setup → verify → 登录校验 → disable）
 *   ③ 登录失败锁定（3 次失败锁定，正确密码也拒绝）
 */

jest.setTimeout(30000);

const stamp = Date.now();
const PASSWORD = 'Str0ng!Passw0rd#2026';
const twoFaUsername = `p302-2fa-admin-${stamp}`;
const lockUsername = `p302-lock-editor-${stamp}`;
const extraUsername = `p302-editor-${stamp}`;

let twoFaUserId = 0;

/** 每个登录请求后清空登录限流桶，避免 setup 里 LOGIN_RATE_LIMIT_MAX=3 干扰流程用例 */
function resetLoginLimit() {
  loginRateLimitStore.resetAll();
}

async function login(username: string, password: string, totpCode?: string) {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ username, password, ...(totpCode ? { totpCode } : {}) });
  resetLoginLimit();
  return res;
}

describe('P3-02 认证与权限', () => {
  beforeAll(async () => {
    const hash = await bcrypt.hash(PASSWORD, 10);
    const created = await prisma.user.create({
      data: { username: twoFaUsername, password: hash, role: 'admin' },
    });
    twoFaUserId = created.id;
    await prisma.user.create({
      data: { username: lockUsername, password: hash, role: 'editor' },
    });
    await prisma.user.create({
      data: { username: extraUsername, password: hash, role: 'editor' },
    });
  });

  afterAll(async () => {
    await prisma.loginAttemptLog.deleteMany({
      where: { username: { in: [twoFaUsername, lockUsername, extraUsername] } },
    });
    await prisma.user.deleteMany({
      where: { username: { in: [twoFaUsername, lockUsername, extraUsername] } },
    });
    await closeDb();
  });

  describe('权限矩阵', () => {
    it('访客访问管理接口返回 401', async () => {
      const list = await request(app).get('/api/admin/news');
      const create = await request(app).post('/api/admin/news').send({ title: 'x' });
      expect(list.status).toBe(401);
      expect(list.body.code).toBe('UNAUTHORIZED');
      expect(create.status).toBe(401);
    });

    it('editor 可读管理列表，但写操作被 403 拦截', async () => {
      const list = await request(app).get('/api/admin/news').set(editorHeader());
      expect(list.status).toBe(200);
      expect(list.body.code).toBe('OK');

      const create = await request(app)
        .post('/api/admin/news')
        .set(editorHeader())
        .send({ title: 'x', slug: `p302-news-${stamp}`, summary: 's', content: 'c' });
      expect(create.status).toBe(403);
      expect(create.body.code).toBe('FORBIDDEN');

      const del = await request(app).delete('/api/admin/news/999999').set(editorHeader());
      expect(del.status).toBe(403);

      const users = await request(app).get('/api/admin/users').set(editorHeader());
      expect(users.status).toBe(403);
    });

    it('admin 可执行写操作并访问仅管理员接口', async () => {
      const users = await request(app).get('/api/admin/users').set(adminHeader());
      expect(users.status).toBe(200);

      const created = await request(app)
        .post('/api/admin/news')
        .set(adminHeader())
        .send({
          title: '权限矩阵新闻',
          slug: `p302-admin-news-${stamp}`,
          summary: '摘要',
          content: '正文',
        });
      expect(created.status).toBe(201);

      const removed = await request(app)
        .delete(`/api/admin/news/${created.body.data.id}`)
        .set(adminHeader());
      expect(removed.status).toBe(200);
    });
  });

  describe('2FA 流程', () => {
    const userToken = () => userHeader({ id: twoFaUserId, username: twoFaUsername, role: 'admin' });

    it('/auth/me 返回 twoFactorEnabled=false', async () => {
      const res = await request(app).get('/api/auth/me').set(userToken());
      expect(res.status).toBe(200);
      expect(Object.keys(res.body.data.user).sort()).toEqual([
        'id',
        'role',
        'twoFactorEnabled',
        'username',
      ]);
      expect(res.body.data.user.twoFactorEnabled).toBe(false);
    });

    it('setup 生成 secret，verify 启用 2FA 后 /me 立即为 true', async () => {
      const meBefore = await request(app).get('/api/auth/me').set(userToken());
      expect(meBefore.body.data.user.twoFactorEnabled).toBe(false);

      const setup = await request(app).get('/api/auth/2fa/setup').set(userToken());
      expect(setup.status).toBe(200);
      const secret = setup.body.data.secret as string;
      expect(secret.length).toBeGreaterThan(0);

      const bad = await request(app)
        .post('/api/auth/2fa/verify')
        .set(userToken())
        .send({ password: PASSWORD, totpCode: '000000' });
      expect(bad.status).toBe(401);

      const ok = await request(app)
        .post('/api/auth/2fa/verify')
        .set(userToken())
        .send({ password: PASSWORD, totpCode: authenticator.generate(secret) });
      expect(ok.status).toBe(200);
      expect(ok.body.data.twoFactorEnabled).toBe(true);

      const meAfter = await request(app).get('/api/auth/me').set(userToken());
      expect(meAfter.body.data.user.twoFactorEnabled).toBe(true);
    });

    it('启用后登录必须携带正确的 TOTP', async () => {
      const user = await prisma.user.findUniqueOrThrow({ where: { username: twoFaUsername } });

      const missing = await login(twoFaUsername, PASSWORD);
      expect(missing.status).toBe(428);
      expect(missing.body.code).toBe('TWO_FA_REQUIRED');

      const wrong = await login(twoFaUsername, PASSWORD, '000000');
      expect(wrong.status).toBe(401);
      expect(wrong.body.code).toBe('INVALID_CREDENTIALS');

      const ok = await login(
        twoFaUsername,
        PASSWORD,
        authenticator.generate(user.twoFactorSecret as string),
      );
      expect(ok.status).toBe(200);
      expect(ok.body.data.user.twoFactorEnabled).toBe(true);
      expect(ok.body.data.token).toBeTruthy();
    });

    it('disable 需要密码 + 当前 TOTP，关闭后 /me 为 false', async () => {
      const user = await prisma.user.findUniqueOrThrow({ where: { username: twoFaUsername } });

      const noCode = await request(app)
        .post('/api/auth/2fa/disable')
        .set(userToken())
        .send({ password: PASSWORD });
      expect(noCode.status).toBe(422);

      const wrongCode = await request(app)
        .post('/api/auth/2fa/disable')
        .set(userToken())
        .send({ password: PASSWORD, totpCode: '000000' });
      expect(wrongCode.status).toBe(401);

      const ok = await request(app)
        .post('/api/auth/2fa/disable')
        .set(userToken())
        .send({
          password: PASSWORD,
          totpCode: authenticator.generate(user.twoFactorSecret as string),
        });
      expect(ok.status).toBe(200);
      expect(ok.body.data.twoFactorEnabled).toBe(false);

      const me = await request(app).get('/api/auth/me').set(userToken());
      expect(me.body.data.user.twoFactorEnabled).toBe(false);
    });
  });

  describe('登录锁定', () => {
    it('连续 3 次密码错误后锁定，正确密码也返回 423', async () => {
      const first = await login(lockUsername, 'WrongPass!123456');
      expect(first.status).toBe(401);
      expect(first.body.attemptsLeft).toBe(2);

      const second = await login(lockUsername, 'WrongPass!123456');
      expect(second.status).toBe(401);

      const third = await login(lockUsername, 'WrongPass!123456');
      expect(third.status).toBe(423);
      expect(third.body.code).toBe('ACCOUNT_LOCKED');

      const locked = await prisma.user.findUniqueOrThrow({ where: { username: lockUsername } });
      expect(locked.failedAttempts).toBe(3);
      expect(locked.lockedUntil).not.toBeNull();

      const correct = await login(lockUsername, PASSWORD);
      expect(correct.status).toBe(423);

      // 模拟锁定到期，验证成功后计数清零
      await prisma.user.update({
        where: { username: lockUsername },
        data: { lockedUntil: null, failedAttempts: 0 },
      });
      const unlocked = await login(lockUsername, PASSWORD);
      expect(unlocked.status).toBe(200);
      const after = await prisma.user.findUniqueOrThrow({ where: { username: lockUsername } });
      expect(after.failedAttempts).toBe(0);
      expect(after.lockedUntil).toBeNull();
    });
  });

  describe('修改密码', () => {
    const NEW_PASSWORD = 'N3w!Passw0rd#2026X';

    it('校验当前密码与强度，改密后旧密码失效、新密码可登录', async () => {
      const user = await prisma.user.findUniqueOrThrow({ where: { username: extraUsername } });
      const token = () =>
        userHeader({ id: user.id, username: extraUsername, role: 'editor' });

      const wrongCurrent = await request(app)
        .post('/api/auth/password/change')
        .set(token())
        .send({ currentPassword: 'Wrong!Passw0rd#2026', newPassword: NEW_PASSWORD });
      expect(wrongCurrent.status).toBe(401);
      expect(wrongCurrent.body.code).toBe('INVALID_CREDENTIALS');

      const weak = await request(app)
        .post('/api/auth/password/change')
        .set(token())
        .send({ currentPassword: PASSWORD, newPassword: '123456' });
      expect(weak.status).toBe(422);
      expect(weak.body.code).toBe('WEAK_PASSWORD');
      expect(Array.isArray(weak.body.details.errors)).toBe(true);

      const same = await request(app)
        .post('/api/auth/password/change')
        .set(token())
        .send({ currentPassword: PASSWORD, newPassword: PASSWORD });
      expect(same.status).toBe(422);
      expect(same.body.code).toBe('WEAK_PASSWORD');

      const ok = await request(app)
        .post('/api/auth/password/change')
        .set(token())
        .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
      expect(ok.status).toBe(200);
      expect(ok.body.data.ok).toBe(true);

      const oldLogin = await login(extraUsername, PASSWORD);
      expect(oldLogin.status).toBe(401);

      const newLogin = await login(extraUsername, NEW_PASSWORD);
      expect(newLogin.status).toBe(200);
      expect(newLogin.body.data.token).toBeTruthy();
    });
  });
});
