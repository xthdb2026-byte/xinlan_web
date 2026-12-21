import { generateStrongPassword, validatePasswordStrength } from '@/lib/password';

describe('validatePasswordStrength', () => {
  it('缺项时给出逐条提示', () => {
    const result = validatePasswordStrength('abc');
    expect(result.ok).toBe(false);
    expect(result.errors.join()).toContain('长度');
    expect(result.errors.join()).toContain('大写');
  });

  it('不允许包含用户名', () => {
    const result = validatePasswordStrength('Xl9!adminQw2', 'admin');
    expect(result.ok).toBe(false);
    expect(result.errors.join()).toContain('用户名');
  });

  it('不允许 3 位连续/重复字符', () => {
    expect(validatePasswordStrength('Abcdef1!', 'u').errors.join()).toContain('连续');
    expect(validatePasswordStrength('Aaa1!xyz9Q', 'u').errors.join()).toContain('连续');
  });

  it('合规密码通过并给出评分', () => {
    const result = validatePasswordStrength('Kq7!mZ2vRt5#', 'admin');
    expect(result.ok).toBe(true);
    expect(result.score).toBeGreaterThanOrEqual(3);
  });
});

describe('generateStrongPassword', () => {
  it('生成的密码满足完整策略（多次抽样）', () => {
    for (let i = 0; i < 30; i++) {
      const pw = generateStrongPassword(16, 'admin');
      expect(pw.length).toBe(16);
      expect(validatePasswordStrength(pw, 'admin').ok).toBe(true);
    }
  });

  it('长度被限制在 12~32 之间', () => {
    expect(generateStrongPassword(4).length).toBe(12);
    expect(generateStrongPassword(99).length).toBe(32);
  });
});
