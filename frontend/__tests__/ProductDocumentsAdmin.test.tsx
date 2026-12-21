import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdminProductDocumentsPage from '@/app/admin/product-documents/page';
import {
  getAdminProductDocuments,
  getAdminList,
  createProductDocument,
  deleteProductDocument,
  uploadProductDocument,
} from '@/lib/api';

jest.mock('@/lib/api', () => ({
  getAdminProductDocuments: jest.fn(),
  getAdminList: jest.fn(),
  createProductDocument: jest.fn(),
  updateProductDocument: jest.fn(),
  deleteProductDocument: jest.fn(),
  uploadProductDocument: jest.fn(),
  getMediaUrl: (url: string) => url,
}));

const mockedList = getAdminProductDocuments as jest.MockedFunction<typeof getAdminProductDocuments>;
const mockedAdminList = getAdminList as jest.MockedFunction<typeof getAdminList>;
const mockedCreate = createProductDocument as jest.MockedFunction<typeof createProductDocument>;
const mockedDelete = deleteProductDocument as jest.MockedFunction<typeof deleteProductDocument>;
const mockedUpload = uploadProductDocument as jest.MockedFunction<typeof uploadProductDocument>;

const docItem = {
  id: 7,
  productId: 1,
  title: 'XL-ITS-200 产品白皮书',
  description: null,
  category: 'whitepaper' as const,
  fileName: 'whitepaper.pdf',
  fileUrl: '/uploads/product-docs/whitepaper.pdf',
  fileType: 'application/pdf',
  fileSize: 2048,
  downloadCount: 12,
  version: 'V2.1',
  sortOrder: 0,
  status: 'active' as const,
  publishedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
  product: { id: 1, name: '智能交通信号机', slug: 'its-200' },
};

beforeEach(() => {
  jest.clearAllMocks();
  mockedList.mockResolvedValue({
    items: [docItem],
    pagination: { total: 23, page: 1, pageSize: 10, totalPages: 3 },
  });
  mockedAdminList.mockResolvedValue({
    items: [{ id: 1, name: '智能交通信号机', slug: 'its-200', category: '硬件产品', description: '' }],
    total: 1,
    page: 1,
    pageSize: 100,
  } as never);
  mockedCreate.mockResolvedValue(docItem);
  mockedDelete.mockResolvedValue({ ok: true });
  mockedUpload.mockResolvedValue({
    fileName: 'manual.pdf',
    fileUrl: '/uploads/product-docs/manual.pdf',
    fileType: 'application/pdf',
    fileSize: 10240,
  });
});

describe('资料文档后台', () => {
  it('使用嵌套分页 pagination.total 展示总条数与页码', async () => {
    render(<AdminProductDocumentsPage />);

    expect(await screen.findByText('XL-ITS-200 产品白皮书')).toBeInTheDocument();
    // total 来自 data.pagination.total（23），非扁平字段（页头与页脚各展示一次）
    expect(screen.getAllByText('23').length).toBeGreaterThan(0);
    expect(screen.getByText(/1\/3 页/)).toBeInTheDocument();
    expect(screen.getByText('智能交通信号机')).toBeInTheDocument();
    expect(mockedList).toHaveBeenCalledWith({ page: 1, pageSize: 10 });
  });

  it('上传文档后创建记录：上传返回无 id 的元信息，创建另调 POST', async () => {
    const user = userEvent.setup();
    const { container } = render(<AdminProductDocumentsPage />);

    await screen.findByText('XL-ITS-200 产品白皮书');
    await user.click(screen.getByRole('button', { name: /新建文档/ }));

    // 选择产品
    await user.selectOptions(screen.getByLabelText(/所属产品/), '1');

    // 上传文件（选中即校验通过 → 调用 uploadProductDocument）
    const fileInput = container.querySelector('input[type="file"]') as HTMLInputElement;
    const file = new File(['%PDF-1.4'], 'manual.pdf', { type: 'application/pdf' });
    await user.upload(fileInput, file);

    await waitFor(() => expect(mockedUpload).toHaveBeenCalledWith(file));
    // 上传返回值没有 id，表单里应显示文件名与大小
    expect(await screen.findByText(/manual\.pdf/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '创建' }));

    await waitFor(() => expect(mockedCreate).toHaveBeenCalled());
    const payload = mockedCreate.mock.calls[0][0];
    expect(payload).toMatchObject({
      productId: 1,
      title: 'manual',
      fileName: 'manual.pdf',
      fileUrl: '/uploads/product-docs/manual.pdf',
      fileType: 'application/pdf',
      fileSize: 10240,
      category: 'manual',
      status: 'active',
    });
  });

  it('未上传文件/未填外链时前端拦截，不发创建请求', async () => {
    const user = userEvent.setup();
    render(<AdminProductDocumentsPage />);

    await screen.findByText('XL-ITS-200 产品白皮书');
    await user.click(screen.getByRole('button', { name: /新建文档/ }));
    await user.selectOptions(screen.getByLabelText(/所属产品/), '1');
    await user.type(screen.getByLabelText(/文档标题/), '测试文档');
    await user.click(screen.getByRole('button', { name: '创建' }));

    expect(await screen.findByText(/请先上传文档/)).toBeInTheDocument();
    expect(mockedCreate).not.toHaveBeenCalled();
  });

  it('删除记录调用 DELETE 接口', async () => {
    const user = userEvent.setup();
    render(<AdminProductDocumentsPage />);

    await screen.findByText('XL-ITS-200 产品白皮书');
    await user.click(screen.getByRole('button', { name: /删除「XL-ITS-200 产品白皮书」/ }));
    await user.click(screen.getByRole('button', { name: '确认删除' }));

    await waitFor(() => expect(mockedDelete).toHaveBeenCalledWith(7));
  });

  it('列表加载失败时用 ErrorNotice 展示并可重试', async () => {
    mockedList.mockRejectedValueOnce(Object.assign(new Error('参数校验失败'), {
      status: 422,
      code: 'VALIDATION_ERROR',
      details: { errors: ['pageSize 不能大于 50'] },
    }));

    const user = userEvent.setup();
    render(<AdminProductDocumentsPage />);

    expect(await screen.findByText('提交内容不符合要求')).toBeInTheDocument();
    expect(screen.getByText('pageSize 不能大于 50')).toBeInTheDocument();

    mockedList.mockResolvedValueOnce({
      items: [],
      pagination: { total: 0, page: 1, pageSize: 10, totalPages: 1 },
    });
    await user.click(screen.getByRole('button', { name: /刷新/ }));
    expect(await screen.findByText(/暂无资料文档/)).toBeInTheDocument();
  });
});
