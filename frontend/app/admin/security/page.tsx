'use client';

import { useState } from 'react';
import SafeImage from '@/components/common/SafeImage';
import {
  KeyRound,
  ShieldCheck,
  ShieldOff,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Copy,
  Check,
  Sparkles,
  QrCode,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import {
  changeOwnPassword,
  getTwoFactorSetup,
  verifyTwoFactor,
  disableTwoFactor,
} from '@/lib/api';
import { generateStrongPassword, validatePasswordStrength } from '@/lib/password';
import type { TwoFactorSetupResult } from '@/lib/api';

type ApiError = Error & {
  code?: string;
  status?: number;
  details?: { errors?: string[]; warnings?: string[]; score?: number; attemptsLeft?: number };
};

const SCORE_LABEL = ['极弱', '弱', '中', '强', '很强'];
const SCORE_COLOR = ['bg-red-500', 'bg-orange-400', 'bg-amber-400', 'bg-lime-500', 'bg-green-500'];

function Message({ type, text }: { type: 'error' | 'success'; text: string }) {
  if (!text) return null;
  const isError = type === 'error';
  return (
    <div
      className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-sm ${
        isError
          ? 'border-red-200 bg-red-50 text-red-600'
          : 'border-green-200 bg-green-50 text-green-700'
      }`}
    >
      {isError ? (
        <AlertCircle className="mt-0.5 h-4 w-4 flex-shrink-0" />
      ) : (
        <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0" />
      )}
      <span>{text}</span>
    </div>
  );
}

export default function AdminSecurityPage() {
  const { user, refreshUser } = useAuth();

  // ===== 修改密码 =====
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwdLoading, setPwdLoading] = useState(false);
  const [pwdError, setPwdError] = useState('');
  const [pwdSuccess, setPwdSuccess] = useState('');

  // ===== 2FA =====
  const [setup, setSetup] = useState<TwoFactorSetupResult | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [twoFaPassword, setTwoFaPassword] = useState('');
  const [twoFaLoading, setTwoFaLoading] = useState(false);
  const [twoFaError, setTwoFaError] = useState('');
  const [twoFaSuccess, setTwoFaSuccess] = useState('');
  const [showDisable, setShowDisable] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);

  const twoFactorEnabled = Boolean(user?.twoFactorEnabled);
  const isAdmin = user?.role === 'admin';
  const strength = validatePasswordStrength(newPassword, user?.username);

  const handleGeneratePassword = () => {
    const generated = generateStrongPassword(16, user?.username);
    setNewPassword(generated);
    setConfirmPassword(generated);
    setPwdError('');
    setPwdSuccess('');
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError('');
    setPwdSuccess('');

    if (!currentPassword) {
      setPwdError('请输入当前密码');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError('两次输入的新密码不一致');
      return;
    }
    if (!strength.ok) {
      setPwdError(`新密码不符合复杂度要求：${strength.errors.join('；')}`);
      return;
    }

    setPwdLoading(true);
    try {
      // 统一使用 POST /auth/password/change（字段名 currentPassword）
      const res = await changeOwnPassword({ currentPassword, newPassword });
      setPwdSuccess(
        `密码修改成功${typeof res.score === 'number' ? `（强度评分 ${res.score}/4）` : ''}，下次登录请使用新密码。`,
      );
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: unknown) {
      const e2 = err as ApiError;
      if (e2.code === 'WEAK_PASSWORD') {
        setPwdError(e2.details?.errors?.join('；') ?? e2.message ?? '新密码强度不足');
      } else if (e2.code === 'INVALID_CREDENTIALS') {
        setPwdError('当前密码错误');
      } else {
        setPwdError(e2.message || '修改密码失败，请稍后重试');
      }
    } finally {
      setPwdLoading(false);
    }
  };

  const handleStartSetup = async () => {
    setTwoFaError('');
    setTwoFaSuccess('');
    setTwoFaLoading(true);
    try {
      const res = await getTwoFactorSetup();
      setSetup(res);
    } catch (err: unknown) {
      const e2 = err as ApiError;
      if (e2.status === 403) setTwoFaError('仅管理员可管理双因素认证，请联系系统管理员操作。');
      else setTwoFaError(e2.message || '获取 2FA 二维码失败，请稍后重试');
    } finally {
      setTwoFaLoading(false);
    }
  };

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFaError('');
    setTwoFaSuccess('');
    if (!/^\d{6}$/.test(totpCode.trim())) {
      setTwoFaError('请输入身份验证器 App 中显示的 6 位动态验证码');
      return;
    }
    if (!twoFaPassword) {
      setTwoFaError('请输入当前密码以确认身份');
      return;
    }
    setTwoFaLoading(true);
    try {
      await verifyTwoFactor({ password: twoFaPassword, totpCode: totpCode.trim() });
      await refreshUser();
      setSetup(null);
      setTotpCode('');
      setTwoFaPassword('');
      setTwoFaSuccess('双因素认证已开启，下次登录需要输入动态验证码。');
    } catch (err: unknown) {
      const e2 = err as ApiError;
      if (e2.code === 'INVALID_CREDENTIALS') setTwoFaError('当前密码或验证码错误，请重试');
      else setTwoFaError(e2.message || '开启 2FA 失败，请稍后重试');
    } finally {
      setTwoFaLoading(false);
    }
  };

  const handleDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    setTwoFaError('');
    setTwoFaSuccess('');
    if (!twoFaPassword) {
      setTwoFaError('请输入当前密码以确认身份');
      return;
    }
    if (twoFactorEnabled && !/^\d{6}$/.test(totpCode.trim())) {
      setTwoFaError('关闭 2FA 需输入当前的 6 位动态验证码');
      return;
    }
    setTwoFaLoading(true);
    try {
      await disableTwoFactor({
        password: twoFaPassword,
        ...(totpCode.trim() ? { totpCode: totpCode.trim() } : {}),
      });
      await refreshUser();
      setShowDisable(false);
      setTotpCode('');
      setTwoFaPassword('');
      setTwoFaSuccess('双因素认证已关闭。');
    } catch (err: unknown) {
      const e2 = err as ApiError;
      if (e2.code === 'INVALID_CREDENTIALS') setTwoFaError('当前密码或验证码错误，请重试');
      else setTwoFaError(e2.message || '关闭 2FA 失败，请稍后重试');
    } finally {
      setTwoFaLoading(false);
    }
  };

  const handleCopySecret = async () => {
    if (!setup?.secret) return;
    try {
      await navigator.clipboard.writeText(setup.secret);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 1500);
    } catch {
      setTwoFaError('复制失败，请手动选中密钥复制');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-ink">安全设置</h1>
        <p className="mt-1 text-sm text-ink-500">
          管理当前账号（{user?.username}）的登录密码与双因素认证。
        </p>
      </div>

      {/* ==================== 修改密码 ==================== */}
      <section className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-ink-100">
        <h2 className="flex items-center gap-2 text-lg font-bold text-ink">
          <KeyRound className="h-5 w-5 text-brand" />
          修改登录密码
        </h2>
        <p className="mt-1 text-sm text-ink-500">
          需先验证当前密码；新密码要求至少 8 位并包含大小写字母、数字与特殊字符，且不得包含用户名或 3 位连续字符。
        </p>

        <form onSubmit={handleChangePassword} className="mt-4 space-y-4">
          {pwdError && <Message type="error" text={pwdError} />}
          {pwdSuccess && <Message type="success" text={pwdSuccess} />}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label htmlFor="currentPassword" className="mb-1.5 block text-sm font-medium text-ink-700">
                当前密码
              </label>
              <input
                id="currentPassword"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full rounded-lg border border-ink-200 px-3 py-2 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
                disabled={pwdLoading}
              />
            </div>
            <div>
              <label htmlFor="newPassword" className="mb-1.5 block text-sm font-medium text-ink-700">
                新密码
              </label>
              <div className="flex gap-2">
                <input
                  id="newPassword"
                  type="text"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full rounded-lg border border-ink-200 px-3 py-2 font-mono text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
                  disabled={pwdLoading}
                />
                <button
                  type="button"
                  onClick={handleGeneratePassword}
                  disabled={pwdLoading}
                  title="生成符合策略的随机强密码"
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-brand-200 bg-brand-50 px-3 py-2 text-sm font-medium text-brand-700 transition-colors hover:bg-brand-100 disabled:opacity-60"
                >
                  <Sparkles className="h-4 w-4" />
                  生成强密码
                </button>
              </div>
            </div>
            <div>
              <label htmlFor="confirmPassword" className="mb-1.5 block text-sm font-medium text-ink-700">
                确认新密码
              </label>
              <input
                id="confirmPassword"
                type="text"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full rounded-lg border border-ink-200 px-3 py-2 font-mono text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
                disabled={pwdLoading}
              />
            </div>
          </div>

          {/* 实时强度提示 */}
          {newPassword && (
            <div className="space-y-2 rounded-lg bg-ink-50/70 p-3">
              <div className="flex items-center gap-3">
                <div className="flex h-1.5 flex-1 gap-1">
                  {[0, 1, 2, 3].map((i) => (
                    <span
                      key={i}
                      className={`h-full flex-1 rounded-full ${
                        i < strength.score ? SCORE_COLOR[strength.score] : 'bg-ink-200'
                      }`}
                    />
                  ))}
                </div>
                <span className="text-xs font-medium text-ink-600">
                  强度：{SCORE_LABEL[strength.score]}
                </span>
              </div>
              {strength.errors.length > 0 && (
                <ul className="list-inside list-disc text-xs text-red-600">
                  {strength.errors.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              )}
              {strength.warnings.length > 0 && (
                <ul className="list-inside list-disc text-xs text-amber-600">
                  {strength.warnings.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={pwdLoading}
              className="inline-flex items-center gap-2 rounded-lg bg-brand px-5 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-600 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {pwdLoading && <Loader2 className="h-4 w-4 animate-spin" />}
              保存新密码
            </button>
          </div>
        </form>
      </section>

      {/* ==================== 双因素认证 ==================== */}
      <section className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-ink-100">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-ink">
              {twoFactorEnabled ? (
                <ShieldCheck className="h-5 w-5 text-green-600" />
              ) : (
                <ShieldOff className="h-5 w-5 text-ink-400" />
              )}
              双因素认证（2FA）
            </h2>
            <p className="mt-1 text-sm text-ink-500">
              开启后登录需在密码之外额外输入身份验证器 App 生成的 6 位动态验证码。
            </p>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
              twoFactorEnabled ? 'bg-green-100 text-green-700' : 'bg-ink-100 text-ink-600'
            }`}
          >
            {twoFactorEnabled ? '已开启' : '未开启'}
          </span>
        </div>

        {!isAdmin && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-700">
            仅管理员可开启/关闭双因素认证，如需启用请联系系统管理员。
          </div>
        )}

        {twoFaError && <div className="mt-4"><Message type="error" text={twoFaError} /></div>}
        {twoFaSuccess && <div className="mt-4"><Message type="success" text={twoFaSuccess} /></div>}

        {/* 已开启：提供关闭入口 */}
        {twoFactorEnabled && !showDisable && (
          <div className="mt-4">
            <button
              type="button"
              onClick={() => {
                setShowDisable(true);
                setTwoFaError('');
                setTwoFaSuccess('');
              }}
              disabled={!isAdmin}
              className="rounded-lg border border-ink-200 px-4 py-2 text-sm font-medium text-ink-600 transition-colors hover:border-red-300 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-60"
            >
              关闭双因素认证
            </button>
          </div>
        )}

        {twoFactorEnabled && showDisable && (
          <form onSubmit={handleDisable} className="mt-4 space-y-3 rounded-lg bg-ink-50/70 p-4">
            <p className="text-sm text-ink-600">关闭 2FA 需再次验证当前密码与动态验证码。</p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="password"
                autoComplete="current-password"
                placeholder="当前密码"
                value={twoFaPassword}
                onChange={(e) => setTwoFaPassword(e.target.value)}
                className="rounded-lg border border-ink-200 px-3 py-2 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
                disabled={twoFaLoading}
              />
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="6 位动态验证码"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                className="rounded-lg border border-ink-200 px-3 py-2 font-mono text-sm tracking-widest focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
                disabled={twoFaLoading}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowDisable(false);
                  setTotpCode('');
                  setTwoFaPassword('');
                  setTwoFaError('');
                }}
                className="rounded-lg border border-ink-200 px-4 py-2 text-sm font-medium text-ink-600 transition-colors hover:border-ink-300"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={twoFaLoading}
                className="inline-flex items-center gap-2 rounded-lg bg-red-500 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-600 disabled:opacity-60"
              >
                {twoFaLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                确认关闭
              </button>
            </div>
          </form>
        )}

        {/* 未开启：开启流程（二维码 + 密钥 + 验证） */}
        {!twoFactorEnabled && !setup && (
          <div className="mt-4">
            <button
              type="button"
              onClick={handleStartSetup}
              disabled={!isAdmin || twoFaLoading}
              className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-600 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {twoFaLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <QrCode className="h-4 w-4" />}
              开启双因素认证
            </button>
          </div>
        )}

        {!twoFactorEnabled && setup && (
          <form onSubmit={handleVerify} className="mt-4 space-y-4 rounded-lg bg-ink-50/70 p-4">
            <p className="text-sm text-ink-600">
              ① 使用身份验证器 App（Google Authenticator / 1Password / Authy 等）扫描二维码；
              ② 输入 App 显示的 6 位验证码与当前密码完成启用。
            </p>
            <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
              <div className="rounded-lg bg-white p-2 ring-1 ring-ink-100">
                <SafeImage
                  src={setup.qrDataUrl}
                  alt="双因素认证二维码"
                  width={160}
                  height={160}
                  unoptimized
                />
              </div>
              <div className="min-w-0 flex-1 space-y-2">
                <p className="text-xs text-ink-500">无法扫码时，可手动输入密钥：</p>
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-md bg-white px-2 py-1.5 font-mono text-xs text-ink-700 ring-1 ring-ink-100">
                    {setup.secret}
                  </code>
                  <button
                    type="button"
                    onClick={handleCopySecret}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-ink-200 px-2 py-1.5 text-xs text-ink-600 transition-colors hover:border-brand-300 hover:text-brand"
                  >
                    {copiedSecret ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedSecret ? '已复制' : '复制'}
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    type="password"
                    autoComplete="current-password"
                    placeholder="当前密码"
                    value={twoFaPassword}
                    onChange={(e) => setTwoFaPassword(e.target.value)}
                    className="rounded-lg border border-ink-200 bg-white px-3 py-2 text-sm focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
                    disabled={twoFaLoading}
                  />
                  <input
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    placeholder="6 位动态验证码"
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className="rounded-lg border border-ink-200 bg-white px-3 py-2 font-mono text-sm tracking-widest focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-100"
                    disabled={twoFaLoading}
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setSetup(null);
                  setTotpCode('');
                  setTwoFaPassword('');
                  setTwoFaError('');
                }}
                className="rounded-lg border border-ink-200 bg-white px-4 py-2 text-sm font-medium text-ink-600 transition-colors hover:border-ink-300"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={twoFaLoading}
                className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-brand-600 disabled:opacity-60"
              >
                {twoFaLoading && <Loader2 className="h-4 w-4 animate-spin" />}
                验证并开启
              </button>
            </div>
          </form>
        )}
      </section>
    </div>
  );
}
