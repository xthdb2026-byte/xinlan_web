// 必须最先导入：加载 .env 并校验 JWT_SECRET（缺失/过弱时直接退出）
import './config/env';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import { notFound, errorHandler } from './middleware/error';
import { globalLimiter, internalLimiter, isLoopbackIp } from './middleware/rateLimit';
import { MAX_JSON_BODY_BYTES } from './config/limits';
import logger, { redactSensitiveString } from './utils/logger';
import { prisma, initDatabase } from './lib/prisma';
import newsRoutes from './routes/news';
import productsRoutes from './routes/products';
import solutionsRoutes from './routes/solutions';
import jobsRoutes from './routes/jobs';
import messagesRoutes from './routes/messages';
import applicationsRoutes from './routes/applications';
import authRoutes from './routes/auth';
import adminRoutes from './routes/admin';
import mediaRoutes, { adminMediaRouter } from './routes/media';
import logoRoutes, { adminLogoRouter } from './routes/logo';
import footerRoutes, { adminFooterRouter } from './routes/footer';
import bannerRoutes from './routes/banners';
import pageConfigRoutes from './routes/pageConfigs';

const app = express();
const PORT = process.env.PORT ?? 3001;

// 信任反向代理：仅当直连对端是本机/内网（Nginx、Docker 网桥）时才采信 X-Forwarded-For，
// 防止公网客户端直连后端时伪造 XFF 冒充内网 IP 绕过限流。
// 若 Nginx 与后端跨主机部署，需把 Nginx 出口 IP 加入 TRUST_PROXY_IPS（逗号分隔）。
const extraTrustedProxies = new Set(
  (process.env.TRUST_PROXY_IPS ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);
app.set('trust proxy', (ip: string) => isLoopbackIp(ip) || extraTrustedProxies.has(ip));

// ==================== 中间件 ====================
app.use(helmet());
app.use(
  cors({
    origin: process.env.FRONTEND_URL ?? 'http://localhost:3000',
    credentials: true,
  }),
);
app.use(express.json({ limit: MAX_JSON_BODY_BYTES }));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
// 访问日志统一走 winston：URL 查询串中的 token/password 等会被脱敏，且不记录请求头与请求体
const httpLogStream = {
  write: (line: string) => logger.info(redactSensitiveString(line.trim())),
};
app.use(
  morgan('dev', {
    stream: httpLogStream,
    skip: () => process.env.NODE_ENV === 'production',
  }),
);

// 限流：
// - internalLimiter：本机/内网（Next SSR、内部调用）独立桶，避免服务端渲染被真实用户配额打成 429
// - globalLimiter：真实客户端按 IP 计数（登录接口与内部请求由 skip 规则排除）
app.use('/api', internalLimiter);
app.use('/api', globalLimiter);

// ==================== 静态文件服务 ====================
app.use('/uploads', express.static('uploads'));

// ==================== 健康检查 ====================
// 增强版：含数据库连通性、运行时长、内存占用，供监控探活与告警使用
app.get('/health', async (_req, res) => {
  const startedAt = process.hrtime();
  let db: 'ok' | 'down' = 'ok';
  let dbLatencyMs = 0;
  try {
    await prisma.$queryRaw`SELECT 1`;
    dbLatencyMs = Math.round(process.hrtime(startedAt)[1] / 1e6);
  } catch {
    db = 'down';
  }
  const mem = process.memoryUsage();
  res.status(db === 'ok' ? 200 : 503).json({
    status: db === 'ok' ? 'ok' : 'degraded',
    db,
    dbLatencyMs,
    uptimeSec: Math.round(process.uptime()),
    memoryMB: Math.round(mem.rss / 1024 / 1024),
    timestamp: new Date().toISOString(),
  });
});

// ==================== 慢请求监控 ====================
// 超过阈值（默认500ms）的 API 请求记录 warn 日志，用于性能劣化排查
const SLOW_REQUEST_MS = Number(process.env.SLOW_REQUEST_MS ?? 500);
app.use('/api', (req, res, next) => {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const costMs = Number(process.hrtime.bigint() - start) / 1e6;
    if (costMs >= SLOW_REQUEST_MS) {
      logger.warn(`[SlowRequest] ${req.method} ${req.originalUrl} cost=${costMs.toFixed(1)}ms status=${res.statusCode}`);
    }
  });
  next();
});

// ==================== API 路由 ====================
app.use('/api/news', newsRoutes);
app.use('/api/products', productsRoutes);
app.use('/api/solutions', solutionsRoutes);
app.use('/api/jobs', jobsRoutes);
app.use('/api/messages', messagesRoutes);
app.use('/api/applications', applicationsRoutes);
app.use('/api/contact', messagesRoutes); // 合作咨询复用 messages 路由
app.use('/api/auth', authRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/admin/media', adminMediaRouter);
app.use('/api/logo', logoRoutes);
app.use('/api/admin/logo', adminLogoRouter);
app.use('/api/footer', footerRoutes);
app.use('/api/admin/footer', adminFooterRouter);
app.use('/api/banners', bannerRoutes);
app.use('/api/page-configs', pageConfigRoutes);
app.use('/api/admin', adminRoutes);

// ==================== 错误处理 ====================
app.use(notFound);
app.use(errorHandler);

// 测试环境（supertest 直接挂载 app）不自动监听端口，避免端口冲突
if (process.env.NODE_ENV !== 'test') {
  // 启动前先设置 SQLite WAL / busy_timeout，失败则直接退出（避免无提示地带病运行）
  initDatabase()
    .then(() => {
      app.listen(PORT, () => {
        logger.info(`🚀 新蓝恒成 API 服务已启动: http://localhost:${PORT}`);
      });
    })
    .catch((err) => {
      logger.error(
        `[Startup] 数据库初始化失败：${err instanceof Error ? err.message : String(err)}`,
      );
      process.exit(1);
    });
}

export default app;
