import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdminListPage from '@/components/admin/AdminListPage';
import { getAdminList } from '@/lib/api';

jest.mock('@/lib/api', () => ({
  getAdminList: jest.fn(),
  deleteAdminItem: jest.fn(),
}));

const mockedGetList = getAdminList as jest.MockedFunction<typeof getAdminList>;

interface Row {
  id: number;
  name: string;
}

const columns = [{ key: 'name', label: '名称' }];

describe('后台列表错误分支', () => {
  it('登录失效时提示重新登录，不展示重试', async () => {
    mockedGetList.mockRejectedValueOnce(
      Object.assign(new Error('未登录'), { status: 401, code: 'UNAUTHORIZED' }),
    );
    render(<AdminListPage<Row> module="news" title="新闻管理" columns={columns} />);

    expect(await screen.findByText('登录状态已失效')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /重新登录/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /重试/ })).not.toBeInTheDocument();
  });

  it('校验类错误展示后端具体原因且不提供重试', async () => {
    mockedGetList.mockRejectedValueOnce(
      Object.assign(new Error('参数校验失败'), {
        status: 422,
        code: 'VALIDATION_ERROR',
        details: { errors: ['pageSize 不能大于 50'] },
      }),
    );
    render(<AdminListPage<Row> module="news" title="新闻管理" columns={columns} />);

    expect(await screen.findByText('提交内容不符合要求')).toBeInTheDocument();
    expect(screen.getByText('pageSize 不能大于 50')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /重试/ })).not.toBeInTheDocument();
  });

  it('网络错误提供重试按钮，点击后重新加载成功', async () => {
    let calls = 0;
    mockedGetList.mockImplementation(async () => {
      calls += 1;
      if (calls === 1) throw new Error('Failed to fetch');
      return {
        items: [{ id: 1, name: '新闻一' }],
        total: 1,
        page: 1,
        pageSize: 10,
      } as never;
    });

    const user = userEvent.setup();
    render(<AdminListPage<Row> module="news" title="新闻管理" columns={columns} />);

    expect(await screen.findByText('网络请求失败')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /重试/ }));

    expect(await screen.findByText('新闻一')).toBeInTheDocument();
    expect(mockedGetList.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText('网络请求失败')).not.toBeInTheDocument();
  });
});
