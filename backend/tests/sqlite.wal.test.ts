import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';
import { applySqlitePragmas, SQLITE_BUSY_TIMEOUT_MS } from '../src/lib/prisma';

/**
 * SQLite WAL 与 busy_timeout：
 * 使用独立探针库（prisma/wal-probe.db），避免影响 jest 共享的 test.db。
 */

const PROBE_URL = 'file:./wal-probe.db';
const probePath = path.resolve(__dirname, '..', 'prisma', 'wal-probe.db');

describe('SQLite WAL 与 busy_timeout', () => {
  let probe: PrismaClient;

  beforeAll(() => {
    probe = new PrismaClient({ datasources: { db: { url: PROBE_URL } } });
  });

  afterAll(async () => {
    await probe.$disconnect();
    for (const suffix of ['', '-wal', '-shm']) {
      const file = `${probePath}${suffix}`;
      if (fs.existsSync(file)) fs.rmSync(file);
    }
  });

  it('启动辅助函数启用 WAL 并设置 busy_timeout', async () => {
    const result = await applySqlitePragmas(probe);

    expect(result).not.toBeNull();
    expect(result?.journalMode).toBe('wal');
    expect(result?.busyTimeoutMs).toBe(SQLITE_BUSY_TIMEOUT_MS);

    const mode = await probe.$queryRawUnsafe<Array<{ journal_mode: string }>>(
      'PRAGMA journal_mode',
    );
    expect(String(mode[0]?.journal_mode).toLowerCase()).toBe('wal');

    const busy = await probe.$queryRawUnsafe<Array<{ timeout: number }>>(
      'PRAGMA busy_timeout',
    );
    expect(Number(busy[0]?.timeout)).toBe(SQLITE_BUSY_TIMEOUT_MS);
  });
});
