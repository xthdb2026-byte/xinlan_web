import rateLimit, { MemoryStore } from 'express-rate-limit';
import type { Request, Response, NextFunction } from 'express';
import logger from '../utils/logger';

/**
 * 限流分层策略（三个独立 store，互不共享计数）：
 *   I) internalLimiter   — 内部请求（SSR/本机/内网反代）专属桶，阈值 15min/RATE_LIMIT_INTERNAL_MAX
 *   A) globalLimiter     — 真实客户端全局限流：排除登录接口与内部请求，阈值 15min/RATE_LIMIT_MAX
 *   B) loginRateLimiter  — 登录专属限流：维度=IP+用户名、阈值 15min/LOGIN_RATE_LIMIT_MAX
 *
 * 内部请求判定基于 req.ip；配合 app.ts 的 trust proxy 白名单，
 * 只有经可信反代（Nginx）追加的 X-Forwarded-For 才会被视为客户端 IP，
 * 直连客户端无法伪造内网地址绕过限流。
 *
 * 三个 limiter 都 export，供：
 *   - app.ts 注册中间件
 *   - routes/auth.ts 登录成功时执行 store.resetKey(ip+user) 重置当前用户计数
 *   - routes/admin.ts 管理员接口清理/解禁限流记录
 */

export function secondsUntil(ms: number | undefined): number {
  if (!ms || !Number.isFinite(ms)) return 0;
  return Math.max(0, Math.ceil(ms / 1000));
}

/**
 * 是否为本机/内网地址（含 Docker 网桥与常见私有网段）。
 * 用途：
 *   ① 内部请求分桶（SSR 不占用真实用户配额）
 *   ② app.ts 的 trust proxy 判断：只有来自本机/内网反代的对端才信任 X-Forwarded-For
 * 说明：真实客户端经 Nginx 转发后 req.ip 为其公网 IP，不会落入该集合，
 *      因此直连客户端无法通过伪造 X-Forwarded-For 冒充内网来源。
 */
export function isLoopbackIp(ip: string | undefined): boolean {
  if (!ip) return false;
  if (ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1') return true;
  if (ip.startsWith('10.') || ip.startsWith('192.168.')) return true;
  // 172.16.0.0/12：只认第二段 16–31，避免把公网 172.2.x.x 误判为内网而弱化限流
  const m = /^172\.(\d{1,3})\./.exec(ip);
  if (m) {
    const second = Number(m[1]);
    return second >= 16 && second <= 31;
  }
  return false;
}

export const GLOBAL_WINDOW_MS = Number(process.env.RATE_LIMIT_WINDOW_MS ?? 15 * 60 * 1000);
export const GLOBAL_MAX = Number(process.env.RATE_LIMIT_MAX ?? 600);
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
export const LOGIN_MAX = Number(process.env.LOGIN_RATE_LIMIT_MAX ?? 120);
// 内部请求（SSR）通常一次页面渲染会产生多次 API 调用，阈值放宽一个数量级，
// 但仍保留上限，避免内部调用进入死循环时打垮后端。
export const INTERNAL_WINDOW_MS = GLOBAL_WINDOW_MS;
export const INTERNAL_MAX = Number(process.env.RATE_LIMIT_INTERNAL_MAX ?? 6000);

// express-rate-limit v7 的中间件不再暴露 store 属性，这里显式创建并导出，
// 供后台状态页统计命中量、按 key 清理限流记录（否则读到的永远是 undefined）。
export const globalRateLimitStore = new MemoryStore();
export const loginRateLimitStore = new MemoryStore();
export const internalRateLimitStore = new MemoryStore();

// ---------- (I) 内部请求专属限流：只对 SSR/本机/内网来源生效 ----------
export const internalLimiter = rateLimit({
  store: internalRateLimitStore,
  windowMs: INTERNAL_WINDOW_MS,
  limit: INTERNAL_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  // 真实客户端不进入该桶，交给 globalLimiter 按客户端 IP 计数
  skip: (req: Request) => !isLoopbackIp(req.ip),
  handler: (req: Request, res: Response, _next: NextFunction, optionsUsed) => {
    const rl = (req as any).rateLimit;
    const resetMs = rl?.resetTime?.getTime?.()
      ? rl.resetTime.getTime() - Date.now()
      : INTERNAL_WINDOW_MS;
    logger.warn(
      `[RATE-LIMIT:INTERNAL] hit ip=${req.ip} url=${req.originalUrl} ` +
      `used=${rl?.used ?? '?'} retryAfter=${secondsUntil(resetMs)}s`,
    );
    res.status(optionsUsed.statusCode).json({
      code: 'RATE_LIMIT_EXCEEDED',
      message: '内部请求过于频繁，请稍后再试',
      details: {
        limitType: 'internal' as const,
        windowMinutes: Math.round(INTERNAL_WINDOW_MS / 60000),
        retryAfterSeconds: secondsUntil(resetMs),
        maxPerWindow: INTERNAL_MAX,
      },
    });
  },
});

// ---------- (A) 全局限流：对除登录接口外的所有 /api/* 生效 ----------
export const globalLimiter = rateLimit({
  store: globalRateLimitStore,
  windowMs: GLOBAL_WINDOW_MS,
  limit: GLOBAL_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req: Request) => {
    // ① 登录接口走 authLimiter，排除全局，避免两层叠加"正常登录也被 429"
    //    注意：globalLimiter 挂载在 '/api' 上，req.path 已去掉前缀，必须用 originalUrl 判断
    if (req.originalUrl.split('?')[0] === '/api/auth/login') return true;
    // ② 本机/内网来源（SSR、内部调用）：走 internalLimiter 专属桶，不占用真实用户配额
    if (isLoopbackIp(req.ip)) return true;
    return false;
  },
  handler: (req: Request, res: Response, _next: NextFunction, optionsUsed) => {
    const rl = (req as any).rateLimit;
    const nowMs = Math.ceil((rl?.resetTime?.getTime() ?? Date.now()) - Date.now());
    logger.warn(
      `[RATE-LIMIT:GLOBAL] hit ip=${req.ip} xff=${req.headers['x-forwarded-for'] ?? '-'} ` +
      `remaining=${rl?.remaining ?? '?'} used=${rl?.used ?? '?'} ` +
      `retryAfter=${secondsUntil(nowMs)}s url=${req.originalUrl} ua=${String(req.headers['user-agent'] ?? '').slice(0, 80)}`,
    );
    const resetMs = rl?.resetTime?.getTime?.()
      ? rl.resetTime.getTime() - Date.now()
      : GLOBAL_WINDOW_MS;
    const payload = {
      code: 'RATE_LIMIT_EXCEEDED',
      message: '请求过于频繁，请稍后再试',
      details: {
        limitType: 'global_api' as const,
        windowMinutes: Math.round(GLOBAL_WINDOW_MS / 60000),
        retryAfterSeconds: secondsUntil(resetMs),
        hint: '若您在公司/校园/家庭共享网络下，可能是多人共用同一公网IP触发；请稍后重试或联系管理员临时解禁。',
      },
    };
    res.status(optionsUsed.statusCode).json(payload);
  },
});

// ---------- (B) 登录接口专属限流：仅对 POST /api/auth/login 生效 ----------
export const loginRateLimiter = rateLimit({
  store: loginRateLimitStore,
  windowMs: LOGIN_WINDOW_MS,
  limit: LOGIN_MAX,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: false, // 成功登录也计一次，防止"成功后用脚本重登录"
  keyGenerator: (req: Request) => {
    // 维度：客户端真实 IP（trust proxy 解析 XFF 后的结果）
    // 同时拼接用户名字段"影子"：避免同一公司出口下所有员工共用 IP、
    // 某一个人被锁导致其他人也被限流（代价是暴力破解方也会按 username 分散计数，
    // 但后面的账户锁定是 per-user 的，能补足这一点）
    const bodyUser =
      req.body && typeof req.body === 'object' && typeof (req.body as any).username === 'string'
        ? `|${(req.body as any).username.trim().toLowerCase()}`
        : '';
    return `${req.ip}${bodyUser}`;
  },
  handler: (req: Request, res: Response, _next: NextFunction, optionsUsed) => {
    const rl = (req as any).rateLimit;
    const resetMs = rl?.resetTime?.getTime?.()
      ? rl.resetTime.getTime() - Date.now()
      : LOGIN_WINDOW_MS;
    logger.warn(
      `[RATE-LIMIT:LOGIN] hit ip=${req.ip} xff=${req.headers['x-forwarded-for'] ?? '-'} ` +
      `remaining=${rl?.remaining ?? '?'} retryAfter=${secondsUntil(resetMs)}s ` +
      `username=${(req.body as any)?.username ?? '-'} ua=${String(req.headers['user-agent'] ?? '').slice(0, 80)}`,
    );
    const payload = {
      code: 'LOGIN_RATE_LIMIT_EXCEEDED',
      message: '登录尝试过于频繁，请 15 分钟后再试',
      details: {
        limitType: 'login' as const,
        windowMinutes: Math.round(LOGIN_WINDOW_MS / 60000),
        retryAfterSeconds: secondsUntil(resetMs),
        maxPerWindow: LOGIN_MAX,
        hint: '多人共用一个网络出口（公司WIFI/校园网）时会按"IP+用户名"合并计数；建议稍后重试，或联系管理员临时解锁限流记录。',
      },
    };
    res.status(optionsUsed.statusCode).json(payload);
  },
});

/**
 * 便捷方法：构造登录 limiter 的限流 key（与 keyGenerator 规则完全一致），
 * 用于 auth.ts 登录成功后 "清零该用户计数"，以及 admin 清理接口按 IP+user 精确清理。
 */
export function buildLoginRateLimitKey(ip: string, username?: string): string {
  const safeIp = ip || 'unknown';
  if (!username) return safeIp;
  return `${safeIp}|${username.trim().toLowerCase()}`;
}

/**
 * 统计 MemoryStore 当前已记录的限流 key 数量，供后台状态页展示真实读数。
 * current 与 previous 中的 key 互不重复（命中时从 previous 迁移到 current）。
 */
export function countStoreKeys(store: MemoryStore): number {
  return store.current.size + store.previous.size;
}

/** 列出 MemoryStore 中全部限流 key（用于按 IP/用户名批量清理） */
export function listStoreKeys(store: MemoryStore): string[] {
  return [...store.previous.keys(), ...store.current.keys()];
}
