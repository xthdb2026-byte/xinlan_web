/**
 * 校验 API 基址在浏览器端 / 服务端 SSR 的解析分支：
 * Docker 部署下容器内 127.0.0.1/localhost 并非后端位置，SSR 必须走 API_INTERNAL_BASE。
 * 测试环境为 jsdom（jest.setup 依赖 window），服务端场景通过置空 window 模拟。
 */

const ORIGINAL_ENV = { ...process.env };

function setupBrowser(origin = 'https://www.example.com') {
  Object.defineProperty(globalThis, 'window', {
    value: { location: { origin } },
    configurable: true,
    writable: true,
  });
}

function setupServer() {
  Object.defineProperty(globalThis, 'window', {
    value: undefined,
    configurable: true,
    writable: true,
  });
}

async function resolveApiBase(): Promise<string> {
  const mod = await import('@/lib/api');
  return mod.resolveApiBase();
}

beforeEach(() => {
  jest.resetModules();
  process.env = { ...ORIGINAL_ENV };
  delete process.env.NEXT_PUBLIC_API_BASE;
  delete process.env.API_INTERNAL_BASE;
  setupServer();
});

afterAll(() => {
  process.env = { ...ORIGINAL_ENV };
  (global as any).window = undefined;
});

describe('resolveApiBase - 浏览器端', () => {
  it('未配置 NEXT_PUBLIC_API_BASE 时走同源 /api', async () => {
    setupBrowser();
    expect(await resolveApiBase()).toBe('https://www.example.com/api');
  });

  it('配置对外地址时优先使用该地址', async () => {
    setupBrowser();
    process.env.NEXT_PUBLIC_API_BASE = 'https://api.example.com/api';
    expect(await resolveApiBase()).toBe('https://api.example.com/api');
  });

  it('对外地址只给源地址时自动补 /api', async () => {
    setupBrowser();
    process.env.NEXT_PUBLIC_API_BASE = 'https://api.example.com/';
    expect(await resolveApiBase()).toBe('https://api.example.com/api');
  });

  it('忽略仅服务端可见的 API_INTERNAL_BASE（容器内地址不可用于浏览器）', async () => {
    setupBrowser();
    process.env.API_INTERNAL_BASE = 'http://backend:3001';
    expect(await resolveApiBase()).toBe('https://www.example.com/api');
  });
});

describe('resolveApiBase - 服务端 SSR', () => {
  it('优先使用容器内地址 API_INTERNAL_BASE', async () => {
    process.env.API_INTERNAL_BASE = 'http://backend:3001';
    process.env.NEXT_PUBLIC_API_BASE = 'https://api.example.com/api';
    expect(await resolveApiBase()).toBe('http://backend:3001/api');
  });

  it('API_INTERNAL_BASE 已含 /api 时保持原值', async () => {
    process.env.API_INTERNAL_BASE = 'http://backend:3001/api';
    expect(await resolveApiBase()).toBe('http://backend:3001/api');
  });

  it('未配置时兼容旧的 NEXT_PUBLIC_API_BASE', async () => {
    process.env.NEXT_PUBLIC_API_BASE = 'https://api.example.com/api';
    expect(await resolveApiBase()).toBe('https://api.example.com/api');
  });

  it('全部未配置时回退本机 127.0.0.1:3001', async () => {
    expect(await resolveApiBase()).toBe('http://127.0.0.1:3001/api');
  });
});
