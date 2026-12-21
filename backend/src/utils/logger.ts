import winston from 'winston';

/**
 * 日志脱敏：
 *  - 元数据中命中敏感键（密码/token/secret/验证码/Cookie/Authorization 等）的值统一替换为 ***
 *  - 字符串消息中形如 "password":"xxx"、token=xxx、Bearer xxx 的片段做兜底替换
 * 目的是保证任何日志（含错误堆栈、请求体片段）都不会落盘明文凭据。
 */

const SENSITIVE_KEY =
  /(password|passwd|pwd|secret|token|authorization|cookie|totp|otp|verificationcode|verifycode|smscode|emailcode|captcha)/i;

// 同时覆盖 JSON（"password":"x"）、表单/查询串（token=x）与对象字面量风格
const SENSITIVE_PAIR =
  /("?(?:password|passwd|pwd|token|accessToken|refreshToken|authorization|cookie|secret|totpCode|otpCode|verificationCode|verifyCode|smsCode|emailCode|captcha)"?\s*[:=]\s*)("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;&}]+)/gi;

const BEARER_TOKEN = /Bearer\s+[A-Za-z0-9._~+/=-]+/gi;

export function redactSensitiveString(value: string): string {
  return value.replace(BEARER_TOKEN, 'Bearer ***').replace(SENSITIVE_PAIR, '$1"***"');
}

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[Truncated]';
  if (value == null) return value;
  if (typeof value === 'string') return redactSensitiveString(value);
  if (typeof value !== 'object') return value;
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return `[Buffer ${value.length} bytes]`;
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactSensitiveString(value.message),
      stack: value.stack ? redactSensitiveString(value.stack) : undefined,
    };
  }
  if (Array.isArray(value)) return value.map((item) => redactSensitiveData(item, depth + 1));

  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    result[key] = SENSITIVE_KEY.test(key) ? '***' : redactSensitiveData(item, depth + 1);
  }
  return result;
}

export const redactFormat = winston.format((info) => {
  for (const key of Object.keys(info)) {
    if (key === 'level' || key === 'message' || key === 'timestamp' || key === 'service') continue;
    info[key] = SENSITIVE_KEY.test(key) ? '***' : redactSensitiveData(info[key]);
  }
  if (typeof info.message === 'string') {
    info.message = redactSensitiveString(info.message);
  }
  if (typeof info.stack === 'string') {
    info.stack = redactSensitiveString(info.stack);
  }
  return info;
});

const logger = winston.createLogger({
  level: process.env.NODE_ENV === 'production' ? 'info' : 'debug',
  format: winston.format.combine(
    winston.format.errors({ stack: true }),
    redactFormat(),
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.json(),
  ),
  defaultMeta: { service: 'xinlan-api' },
  transports: [
    new winston.transports.File({ filename: 'logs/error.log', level: 'error' }),
    new winston.transports.File({ filename: 'logs/combined.log' }),
  ],
});

if (process.env.NODE_ENV !== 'production') {
  logger.add(
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple(),
      ),
    }),
  );
}

export default logger;
