import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdminLoginPage from '@/app/admin/login/page';
import { useAuth } from '@/context/AuthContext';
import { getCurrentUser } from '@/lib/api';

jest.mock('@/context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/lib/api', () => ({ getCurrentUser: jest.fn() }));

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedGetCurrentUser = getCurrentUser as jest.MockedFunction<typeof getCurrentUser>;

const login = jest.fn();
const assign = jest.fn();

function twoFaRequired() {
  return Object.assign(new Error('该账户已开启双因素认证，请输入 6 位 TOTP 验证码'), {
    code: 'TWO_FA_REQUIRED',
    status: 428,
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  mockedUseAuth.mockReturnValue({
    user: null,
    loading: false,
    login,
    logout: jest.fn(),
    refreshUser: jest.fn(),
  });
  mockedGetCurrentUser.mockRejectedValue(new Error('no token'));
  // 登录成功后页面会 window.location.assign('/admin')，jsdom 不支持真实跳转
  Object.defineProperty(window, 'location', {
    configurable: true,
    writable: true,
    value: { origin: 'http://localhost', assign },
  });
});

async function fillCredentials() {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText('用户名'), 'admin');
  await user.type(screen.getByLabelText('密码'), 'secret');
  return user;
}

describe('登录页 2FA 闭环', () => {
  it('密码正确但需 2FA 时展示验证码输入框，提交后携带 totpCode', async () => {
    login.mockRejectedValueOnce(twoFaRequired());
    render(<AdminLoginPage />);

    const user = await fillCredentials();
    await user.click(screen.getByRole('button', { name: '登录' }));

    // 第一步：不应显示"联系管理员"式错误，而是进入验证码步骤
    const totpInput = await screen.findByLabelText('动态验证码（2FA）');
    expect(login).toHaveBeenCalledWith('admin', 'secret', undefined);

    login.mockResolvedValueOnce(undefined);
    await user.type(totpInput, '123456');
    await user.click(screen.getByRole('button', { name: '验证并登录' }));

    await waitFor(() => {
      expect(login).toHaveBeenLastCalledWith('admin', 'secret', '123456');
    });
    await waitFor(() => expect(assign).toHaveBeenCalledWith('/admin'));
  });

  it('验证码不足 6 位时前端拦截，不发起请求', async () => {
    login.mockRejectedValueOnce(twoFaRequired());
    render(<AdminLoginPage />);

    const user = await fillCredentials();
    await user.click(screen.getByRole('button', { name: '登录' }));
    const totpInput = await screen.findByLabelText('动态验证码（2FA）');

    await user.type(totpInput, '123');
    await user.click(screen.getByRole('button', { name: '验证并登录' }));

    expect(await screen.findByText('请输入身份验证器 App 中显示的 6 位动态验证码')).toBeInTheDocument();
    expect(login).toHaveBeenCalledTimes(1);
  });

  it('验证码错误时给出提示并停留在当前步骤', async () => {
    login.mockRejectedValueOnce(twoFaRequired());
    render(<AdminLoginPage />);

    const user = await fillCredentials();
    await user.click(screen.getByRole('button', { name: '登录' }));
    const totpInput = await screen.findByLabelText('动态验证码（2FA）');

    login.mockRejectedValueOnce(
      Object.assign(new Error('2FA 验证码错误'), { code: 'INVALID_CREDENTIALS', status: 401 }),
    );
    await user.type(totpInput, '000000');
    await user.click(screen.getByRole('button', { name: '验证并登录' }));

    expect(await screen.findByText(/动态验证码或密码错误/)).toBeInTheDocument();
    expect(screen.getByLabelText('动态验证码（2FA）')).toBeInTheDocument();
  });
});
