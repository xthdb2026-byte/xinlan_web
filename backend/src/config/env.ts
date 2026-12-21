import dotenv from 'dotenv';

// 先加载 .env，且必须早于任何读取 process.env 的模块（auth.ts / rateLimit.ts 均在导入期取值）
dotenv.config();

/** JWT 密钥最小长度：过短易被离线暴力破解 */
const JWT_SECRET_MIN_LENGTH = 32;

/** 已从源码/编排文件中公开过的默认密钥，任何环境都不允许继续使用 */
const FORBIDDEN_JWT_SECRETS = new Set([
  'xinlan-hengcheng-jwt-secret-2026',
  'CHANGE_ME_TO_A_STRONG_RANDOM_STRING',
]);

/** .env.example 中的开发占位值：仅允许本地开发，生产环境禁止 */
const DEV_PLACEHOLDER_JWT_SECRET = 'xinlan-hengcheng-dev-secret-change-in-production';

/**
 * 校验并返回 JWT 签名密钥。
 * 缺失或强度不足时直接终止进程（启动即失败），绝不回落到任何硬编码值。
 */
function resolveJwtSecret(): string {
  const secret = (process.env.JWT_SECRET ?? '').trim();
  const problems: string[] = [];

  if (!secret) {
    problems.push('JWT_SECRET 未配置');
  } else {
    if (secret.length < JWT_SECRET_MIN_LENGTH) {
      problems.push(`JWT_SECRET 长度为 ${secret.length}，至少需要 ${JWT_SECRET_MIN_LENGTH} 位`);
    }
    if (FORBIDDEN_JWT_SECRETS.has(secret)) {
      problems.push('JWT_SECRET 仍是源码/编排中公开过的默认值');
    }
    if (process.env.NODE_ENV === 'production' && secret === DEV_PLACEHOLDER_JWT_SECRET) {
      problems.push('生产环境不得使用 .env.example 中的开发占位密钥');
    }
  }

  if (problems.length > 0) {
    console.error(
      `[Config] 启动中止：${problems.join('；')}。` +
        '请生成强随机密钥后写入环境变量，例如：openssl rand -hex 32',
    );
    process.exit(1);
  }

  if (secret === DEV_PLACEHOLDER_JWT_SECRET) {
    console.warn('[Config] 当前使用开发占位 JWT_SECRET，请勿用于生产环境');
  }

  return secret;
}

export const JWT_SECRET = resolveJwtSecret();
export const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN ?? '7d';
