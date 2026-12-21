# ============================================================
# 新蓝恒成网站 - 后端 Dockerfile（Express + TypeScript + Prisma + SQLite）
# 多阶段构建，运行时执行 prisma migrate deploy 与 seed 初始化
# ============================================================

# ==================== 阶段 1: builder ====================
# 安装全部依赖（含 dev）并编译 TypeScript
FROM node:20-alpine AS builder

# sharp 在 Alpine 上需要原生构建依赖
RUN apk add --no-cache python3 make g++ libc6-compat

WORKDIR /app

# 仅复制依赖描述文件，最大化利用层缓存
COPY package.json package-lock.json* ./

# 安装全部依赖（含 devDependencies，编译 TS 与运行 seed 需要）
RUN npm ci

# 复制 prisma schema 并生成客户端（后续 tsc 编译会引用）
COPY prisma ./prisma
RUN npx prisma generate

# 复制源码与配置
COPY tsconfig.json ./
COPY src ./src

# 编译 TypeScript 输出到 dist/
RUN npm run build

# ==================== 阶段 2: runner ====================
# 仅保留生产依赖与运行时文件
FROM node:20-alpine AS runner

# sharp 在 Alpine 运行时需要这些库；sqlite 提供 sqlite3 CLI，用于 WAL 模式下的 .backup 备份
RUN apk add --no-cache libc6-compat vips-dev sqlite

WORKDIR /app

# 生产环境变量
ENV NODE_ENV=production
ENV PORT=3001
# 数据库文件独立存放于 /app/data，便于 volume 持久化且不覆盖 prisma/schema.prisma
ENV DATABASE_URL=file:/app/data/prod.db

# 创建非 root 用户
RUN addgroup --system --gid 1001 express \
    && adduser --system --uid 1001 express

# 仅安装生产依赖
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev && npm cache clean --force
# prisma CLI 与 tsx 位于 devDependencies，但启动时要执行 migrate deploy / seed，单独安装
RUN npm install --no-save prisma@^5.17.0 tsx@^4.16.2

# 复制 prisma schema 并重新生成客户端（生产依赖内）
COPY prisma ./prisma
RUN npx prisma generate

# 复制编译产物
COPY --from=builder /app/dist ./dist

# 创建数据目录与上传目录并赋权（运行时由 volume 挂载持久化）
RUN mkdir -p /app/data /app/uploads && chown -R express:express /app

# 声明 volume（由 compose 挂载命名卷持久化）
VOLUME ["/app/data", "/app/uploads"]

USER express

EXPOSE 3001

# 健康检查：访问后端 /health 接口
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD node -e "fetch('http://localhost:3001/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

# 启动流程：
#   0. 校验必需环境变量（JWT_SECRET 缺失/过弱立即退出）
#   1. 应用 prisma/migrations 中已提交的正式迁移
#   2. 填充种子数据（upsert 幂等，重启不会重复写入）
#   3. 启动服务
# 不再使用 `prisma db push --accept-data-loss`，避免静默删列/绕过迁移历史。
# 若数据卷是旧版本用 db push 初始化的，首次切换需先做一次基线化（否则报 P3005）：
#   npx prisma migrate resolve --applied <migration_dir_name>（按 migrations 目录顺序逐条执行），
#   之后所有结构变更只通过 prisma migrate deploy 生效。
CMD ["sh", "-c", "node -e \"require('./dist/config/env')\" && npx prisma migrate deploy && npx tsx prisma/seed.ts && node dist/app.js"]
