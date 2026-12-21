import { Writable } from 'stream';
import winston from 'winston';
import { redactFormat, redactSensitiveData, redactSensitiveString } from '../src/utils/logger';

/**
 * P3-07 日志脱敏：
 *  - 结构化元数据中密码/token/secret/验证码等键统一为 ***
 *  - 消息字符串里的 "password":"xxx"、Bearer xxx 等片段被替换
 *  - 实际经过 winston 输出管道后同样不出现明文
 */

describe('P3-07 日志脱敏', () => {
  it('对象中的敏感字段被掩码，普通字段保留', () => {
    const redacted = redactSensitiveData({
      username: 'alice',
      password: 'PlainSecret123',
      oldPassword: 'OldSecret456',
      nested: { token: 'jwt.payload.sig', totpCode: '123456', role: 'admin' },
      list: [{ authorization: 'Bearer abc.def.ghi', cookie: 'token=abc' }],
    }) as Record<string, unknown>;

    expect(redacted.username).toBe('alice');
    expect(redacted.password).toBe('***');
    expect(redacted.oldPassword).toBe('***');

    const nested = redacted.nested as Record<string, unknown>;
    expect(nested.token).toBe('***');
    expect(nested.totpCode).toBe('***');
    expect(nested.role).toBe('admin');

    const first = (redacted.list as Array<Record<string, unknown>>)[0];
    expect(first.authorization).toBe('***');
    expect(first.cookie).toBe('***');
  });

  it('字符串消息中的密钥与 Bearer 片段被替换', () => {
    const message =
      '[Auth] body={"username":"alice","password":"PlainSecret123","totpCode":"123456"} ' +
      'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.payload.sig';
    const out = redactSensitiveString(message);

    expect(out).not.toContain('PlainSecret123');
    expect(out).not.toContain('123456');
    expect(out).not.toContain('eyJhbGciOiJIUzI1NiJ9.payload.sig');
    expect(out).toContain('username');
  });

  it('普通业务日志内容不受影响', () => {
    const message = '[Admin][News] Create success - id=12, slug="hello", by userId=1';
    expect(redactSensitiveString(message)).toBe(message);
  });

  it('经 winston 实际输出后不含明文敏感值', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        lines.push(chunk.toString());
        callback();
      },
    });

    const probe = winston.createLogger({
      format: winston.format.combine(redactFormat(), winston.format.json()),
      transports: [new winston.transports.Stream({ stream })],
    });

    probe.info('login attempt', {
      username: 'alice',
      password: 'PlainSecret123',
      nested: { totpCode: '123456', token: 'jwt.payload.sig' },
    });
    await new Promise((resolve) => setImmediate(resolve));

    const output = lines.join('\n');
    expect(output).not.toContain('PlainSecret123');
    expect(output).not.toContain('123456');
    expect(output).not.toContain('jwt.payload.sig');
    expect(output).toContain('alice');
  });
});
