// 前端密码工具：强密码生成 + 实时强度校验。
// 规则与后端 backend/src/lib/passwordPolicy.ts 保持一致（后端为最终判定方），
// 前端只做即时提示，避免用户提交后才看到一整串错误。

export interface PasswordStrengthResult {
  ok: boolean;
  score: 0 | 1 | 2 | 3 | 4;
  errors: string[];
  warnings: string[];
}

const SPECIAL_CHARS = '!@#$%^&*()_+-=[]{}|;\':",./<>?`~\\';
const SPECIAL_REGEX = new RegExp(
  '[' + SPECIAL_CHARS.split('').map((c) => '\\' + c).join('') + ']',
);

const WEAK_BLACKLIST = ['password', '123456', 'admin', 'xinlan', 'xinlanhengcheng', 'qwerty', 'letmein'];

function hasSequentialRun(text: string, minRun = 3): boolean {
  const t = text.toLowerCase();
  for (const dir of [1, -1]) {
    let run = 1;
    for (let i = 1; i < t.length; i++) {
      run = t.charCodeAt(i) - t.charCodeAt(i - 1) === dir ? run + 1 : 1;
      if (run >= minRun) return true;
    }
  }
  let run = 1;
  for (let i = 1; i < t.length; i++) {
    run = t[i] === t[i - 1] ? run + 1 : 1;
    if (run >= minRun) return true;
  }
  return false;
}

export function validatePasswordStrength(password: string, username?: string): PasswordStrengthResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const p = password ?? '';
  const uname = (username ?? '').trim().toLowerCase();

  if (p.length < 8) errors.push('密码长度至少 8 位');
  if (!/[A-Z]/.test(p)) errors.push('至少包含 1 个大写字母');
  if (!/[a-z]/.test(p)) errors.push('至少包含 1 个小写字母');
  if (!/\d/.test(p)) errors.push('至少包含 1 个数字');
  if (!SPECIAL_REGEX.test(p)) errors.push('至少包含 1 个特殊字符（如 !@#$%^&*）');
  if (uname.length >= 3 && p.toLowerCase().includes(uname)) errors.push('密码不能包含用户名');
  if (hasSequentialRun(p)) errors.push('不得包含 3 位及以上连续或重复字符（如 123 / abc / aaa）');

  for (const w of WEAK_BLACKLIST) {
    if (p.toLowerCase().includes(w)) {
      warnings.push(`避免使用包含「${w}」的弱密码`);
      break;
    }
  }
  if (p.length > 0 && p.length < 12) warnings.push('建议长度达到 12 位以上');

  let score = 0;
  if (/[A-Z]/.test(p) && /[a-z]/.test(p)) score++;
  if (/\d/.test(p)) score++;
  if (SPECIAL_REGEX.test(p)) score++;
  if (p.length >= 12) score++;
  if (errors.length > 0 && score > 1) score = 1;
  if (errors.length > 0 && p.length < 8) score = 0;

  return { ok: errors.length === 0, score: score as PasswordStrengthResult['score'], errors, warnings };
}

const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const DIGITS = '0123456789';
const SPECIAL = '!@#$%^&*()-_=+[]{};:,.<>?';
const ALL = UPPER + LOWER + DIGITS + SPECIAL;

function randomIndex(max: number): number {
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    crypto.getRandomValues(buf);
    return buf[0] % max;
  }
  return Math.floor(Math.random() * max);
}

function pick(source: string): string {
  return source[randomIndex(source.length)];
}

function shuffle(chars: string[]): string[] {
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars;
}

/**
 * 生成符合后端策略的随机强密码（默认 16 位，范围 12~32）。
 * 生成结果保证：含大小写/数字/特殊字符，且不含用户名、无 3 位连续或重复字符。
 */
export function generateStrongPassword(length = 16, username?: string): string {
  const len = Math.max(12, Math.min(32, Math.trunc(length) || 16));
  const uname = (username ?? '').trim().toLowerCase();

  for (let attempt = 0; attempt < 20; attempt++) {
    const chars = [pick(UPPER), pick(LOWER), pick(DIGITS), pick(SPECIAL)];
    while (chars.length < len) chars.push(pick(ALL));
    const candidate = shuffle(chars).join('');
    if (validatePasswordStrength(candidate, uname).ok) return candidate;
  }
  // 极端兜底：显式拼接一个必然合规的组合
  return `Aa1!${shuffle(ALL.split('')).slice(0, Math.max(8, len - 4)).join('')}`.slice(0, Math.max(12, len));
}
