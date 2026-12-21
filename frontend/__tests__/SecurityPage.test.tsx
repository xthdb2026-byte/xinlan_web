import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdminSecurityPage from '@/app/admin/security/page';
import { useAuth } from '@/context/AuthContext';
import {
  changeOwnPassword,
  getTwoFactorSetup,
  verifyTwoFactor,
  disableTwoFactor,
} from '@/lib/api';
import { validatePasswordStrength } from '@/lib/password';

jest.mock('@/context/AuthContext', () => ({ useAuth: jest.fn() }));
jest.mock('@/lib/api', () => ({
  changeOwnPassword: jest.fn(),
  getTwoFactorSetup: jest.fn(),
  verifyTwoFactor: jest.fn(),
  disableTwoFactor: jest.fn(),
}));

const mockedUseAuth = useAuth as jest.MockedFunction<typeof useAuth>;
const mockedChangeOwnPassword = changeOwnPassword as jest.MockedFunction<typeof changeOwnPassword>;
const mockedSetup = getTwoFactorSetup as jest.MockedFunction<typeof getTwoFactorSetup>;
const mockedVerify = verifyTwoFactor as jest.MockedFunction<typeof verifyTwoFactor>;
const mockedDisable = disableTwoFactor as jest.MockedFunction<typeof disableTwoFactor>;

const refreshUser = jest.fn();

function mockUser(twoFactorEnabled: boolean, role = 'admin') {
  mockedUseAuth.mockReturnValue({
    user: { id: 1, username: 'admin', role, twoFactorEnabled },
    loading: false,
    login: jest.fn(),
    logout: jest.fn(),
    refreshUser,
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUser(false);
  mockedChangeOwnPassword.mockResolvedValue({ ok: true, score: 4 });
});

describe('安全设置 - 修改密码', () => {
  it('生成强密码后可直接提交，调用 /auth/password/change 字段 currentPassword', async () => {
    const user = userEvent.setup();
    render(<AdminSecurityPage />);

    await user.type(screen.getByLabelText('当前密码'), 'oldPass1!');
    await user.click(screen.getByRole('button', { name: /生成强密码/ }));

    const newPwd = (screen.getByLabelText('新密码') as HTMLInputElement).value;
    expect(validatePasswordStrength(newPwd, 'admin').ok).toBe(true);
    expect((screen.getByLabelText('确认新密码') as HTMLInputElement).value).toBe(newPwd);

    await user.click(screen.getByRole('button', { name: '保存新密码' }));

    await waitFor(() => {
      expect(mockedChangeOwnPassword).toHaveBeenCalledWith({
        currentPassword: 'oldPass1!',
        newPassword: newPwd,
      });
    });
    expect(await screen.findByText(/密码修改成功/)).toBeInTheDocument();
  });

  it('新密码不符合策略时前端拦截', async () => {
    const user = userEvent.setup();
    render(<AdminSecurityPage />);

    await user.type(screen.getByLabelText('当前密码'), 'oldPass1!');
    await user.type(screen.getByLabelText('新密码'), 'abc');
    await user.type(screen.getByLabelText('确认新密码'), 'abc');
    await user.click(screen.getByRole('button', { name: '保存新密码' }));

    expect(await screen.findByText(/新密码不符合复杂度要求/)).toBeInTheDocument();
    expect(mockedChangeOwnPassword).not.toHaveBeenCalled();
  });
});

describe('安全设置 - 2FA 状态与开启流程', () => {
  it('/auth/me 返回 twoFactorEnabled=false 时显示未开启', () => {
    render(<AdminSecurityPage />);
    expect(screen.getByText('未开启')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /开启双因素认证/ })).toBeInTheDocument();
  });

  it('twoFactorEnabled=true 时显示已开启并提供关闭入口', () => {
    mockUser(true);
    render(<AdminSecurityPage />);
    expect(screen.getByText('已开启')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '关闭双因素认证' })).toBeInTheDocument();
  });

  it('开启流程：展示二维码并用密码+验证码完成启用', async () => {
    mockedSetup.mockResolvedValue({
      secret: 'JBSWY3DPEHPK3PXP',
      qrDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      otpauth: 'otpauth://totp/x',
    });
    mockedVerify.mockResolvedValue({ ok: true, twoFactorEnabled: true });

    const user = userEvent.setup();
    render(<AdminSecurityPage />);

    await user.click(screen.getByRole('button', { name: /开启双因素认证/ }));

    expect(await screen.findByText('JBSWY3DPEHPK3PXP')).toBeInTheDocument();
    expect(screen.getByAltText('双因素认证二维码')).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText('当前密码'), 'oldPass1!');
    await user.type(screen.getByPlaceholderText('6 位动态验证码'), '123456');
    await user.click(screen.getByRole('button', { name: '验证并开启' }));

    await waitFor(() => {
      expect(mockedVerify).toHaveBeenCalledWith({ password: 'oldPass1!', totpCode: '123456' });
    });
    expect(refreshUser).toHaveBeenCalled();
    expect(await screen.findByText(/双因素认证已开启/)).toBeInTheDocument();
    expect(mockedDisable).not.toHaveBeenCalled();
  });

  it('非管理员不展示可用的 2FA 操作', () => {
    mockUser(false, 'editor');
    render(<AdminSecurityPage />);
    expect(screen.getByText(/仅管理员可开启\/关闭双因素认证/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /开启双因素认证/ })).toBeDisabled();
  });
});
