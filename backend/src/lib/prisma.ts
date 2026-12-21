import { PrismaClient } from '@prisma/client';
import logger from '../utils/logger';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['query', 'error', 'warn'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

/** SQLite 写锁等待时间（毫秒），可通过环境变量调整 */
export const SQLITE_BUSY_TIMEOUT_MS = Number(process.env.SQLITE_BUSY_TIMEOUT_MS ?? 5000);

type RawExecutor = Pick<PrismaClient, '$queryRawUnsafe'>;

/**
 * SQLite 并发与一致性设置：
 * - journal_mode=WAL：读写并发，避免 SSR 读请求被写事务长时间阻塞（WAL 模式持久化在库文件中）
 * - busy_timeout：写锁冲突时等待而非立刻返回 SQLITE_BUSY
 * 非 SQLite 数据源（未来切换 MySQL 等）时返回 null 并跳过。
 */
export async function applySqlitePragmas(
  client: RawExecutor = prisma,
): Promise<{ journalMode: string; busyTimeoutMs: number } | null> {
  const url = process.env.DATABASE_URL ?? 'file:';
  if (!url.startsWith('file:')) return null;

  const rows = await client.$queryRawUnsafe<Array<{ journal_mode?: string }>>(
    'PRAGMA journal_mode = WAL',
  );
  await client.$queryRawUnsafe(`PRAGMA busy_timeout = ${SQLITE_BUSY_TIMEOUT_MS}`);

  return {
    journalMode: String(rows[0]?.journal_mode ?? 'unknown').toLowerCase(),
    busyTimeoutMs: SQLITE_BUSY_TIMEOUT_MS,
  };
}

/**
 * 启动时初始化数据库连接参数；WAL 未生效视为启动失败，避免带着错误配置上线。
 * 注意：WAL 会生成 *.db-wal / *.db-shm，备份必须使用 sqlite3 `.backup`，不能直接 cp *.db。
 */
export async function initDatabase(): Promise<void> {
  const result = await applySqlitePragmas();
  if (!result) {
    logger.info('[DB] 非 SQLite 数据源，跳过 WAL/busy_timeout 设置');
    return;
  }
  if (result.journalMode !== 'wal') {
    throw new Error(`SQLite WAL 启用失败，当前 journal_mode=${result.journalMode}`);
  }
  logger.info(
    `[DB] SQLite journal_mode=wal, busy_timeout=${result.busyTimeoutMs}ms`,
  );
}
