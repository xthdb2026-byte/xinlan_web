import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdminFooterPage from '@/app/admin/footer/page';
import {
  getFooterData,
  getAdminFooterLinks,
  updateFooterContact,
  updateFooterLink,
  updateFooterLinkSort,
} from '@/lib/api';
import type { FooterContactData, FooterLinkData } from '@/lib/types';

jest.mock('@/lib/api', () => ({
  getFooterData: jest.fn(),
  updateFooterContact: jest.fn(),
  getAdminFooterLinks: jest.fn(),
  createFooterLink: jest.fn(),
  updateFooterLink: jest.fn(),
  deleteFooterLink: jest.fn(),
  updateFooterLinkSort: jest.fn(),
}));
jest.mock('@/components/admin/FooterPreview', () => ({
  __esModule: true,
  default: () => null,
}));

const mockedGetFooterData = getFooterData as jest.MockedFunction<typeof getFooterData>;
const mockedGetLinks = getAdminFooterLinks as jest.MockedFunction<typeof getAdminFooterLinks>;
const mockedUpdateContact = updateFooterContact as jest.MockedFunction<typeof updateFooterContact>;
const mockedUpdateLink = updateFooterLink as jest.MockedFunction<typeof updateFooterLink>;
const mockedUpdateSort = updateFooterLinkSort as jest.MockedFunction<typeof updateFooterLinkSort>;

const contact: FooterContactData = {
  companyName: '湖南新蓝恒成信息技术有限公司',
  address: '湖南省长沙市',
  phone: '0731-0000000',
  email: 'contact@example.com',
  copyrightText: '湖南新蓝恒成信息技术有限公司 版权所有',
  // 后端公开接口返回的是数据库原始值（JSON 字符串）
  extras: '{"wechat":"xinlan"}' as unknown as Record<string, unknown>,
};

const links: FooterLinkData[] = [
  { id: 1, group: 'info', label: '隐私政策', href: '/privacy', iconName: 'ShieldCheck', openInNew: false, sortOrder: 1, active: true },
  // 与上一条 sortOrder 相同：旧实现「互换 sortOrder」在此场景下无效
  { id: 2, group: 'info', label: '服务条款', href: '/terms', iconName: 'FileText', openInNew: false, sortOrder: 1, active: true },
];

beforeEach(() => {
  jest.clearAllMocks();
  mockedGetFooterData.mockResolvedValue({ contact, links: [] });
  mockedGetLinks.mockResolvedValue(links);
  mockedUpdateSort.mockResolvedValue(links[0]);
  mockedUpdateLink.mockResolvedValue(links[0]);
  mockedUpdateContact.mockResolvedValue(contact);
});

describe('footer 链接管理', () => {
  it('行内开关只提交 active 字段（partial 更新）', async () => {
    const user = userEvent.setup();
    render(<AdminFooterPage />);

    const toggle = await screen.findByRole('switch', { name: '停用「隐私政策」' });
    await user.click(toggle);

    await waitFor(() => {
      expect(mockedUpdateLink).toHaveBeenCalledWith(1, { active: false });
    });
    expect(mockedUpdateLink).toHaveBeenCalledTimes(1);
  });

  it('同组 sortOrder 相同时，下移改为整组重排 1..n', async () => {
    const user = userEvent.setup();
    render(<AdminFooterPage />);

    const rows = await screen.findAllByRole('row');
    // rows[0] 为表头，取第一条数据行的「下移」
    const firstRow = rows[1];
    await user.click(within(firstRow).getByLabelText('下移'));

    await waitFor(() => {
      expect(mockedUpdateSort).toHaveBeenCalledTimes(2);
    });
    const calls = mockedUpdateSort.mock.calls.map(([id, order]) => [id, order]);
    // 整组重排：服务条款到第 1 位、隐私政策到第 2 位
    expect(calls).toEqual(
      expect.arrayContaining([
        [2, 1],
        [1, 2],
      ]),
    );
  });

  it('contact.extras 以对象提交，避免字符串原样回传导致 400', async () => {
    const user = userEvent.setup();
    render(<AdminFooterPage />);

    await user.click(await screen.findByRole('button', { name: '保存' }));

    await waitFor(() => expect(mockedUpdateContact).toHaveBeenCalled());
    const payload = mockedUpdateContact.mock.calls[0][0] as Record<string, unknown>;
    expect(payload.extras).toEqual({ wechat: 'xinlan' });
    expect(typeof payload.extras).not.toBe('string');
  });
});
