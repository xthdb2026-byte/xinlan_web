import { render, screen } from '@testing-library/react';
import ProductDocuments from '@/components/products/ProductDocuments';
import type { ProductDocumentPublic } from '@/lib/types';

const baseDoc: ProductDocumentPublic = {
  id: 1,
  title: 'XL-ITS-200 产品白皮书',
  fileName: 'whitepaper.pdf',
  fileUrl: '/uploads/product-docs/whitepaper.pdf',
  fileType: 'application/pdf',
  fileSize: 2 * 1024 * 1024,
  category: 'whitepaper',
  version: 'V2.1',
  sortOrder: 1,
};

describe('产品详情 - 资料下载区', () => {
  it('无资料（undefined / 空数组）时整块不渲染', () => {
    const { container: c1 } = render(<ProductDocuments />);
    expect(c1).toBeEmptyDOMElement();
    const { container: c2 } = render(<ProductDocuments documents={[]} />);
    expect(c2).toBeEmptyDOMElement();
    expect(screen.queryByText('资料下载')).not.toBeInTheDocument();
  });

  it('展示标题、分类、版本、文件大小与 /uploads 站内下载链接', () => {
    render(<ProductDocuments documents={[baseDoc]} />);

    expect(screen.getByText('资料下载')).toBeInTheDocument();
    expect(screen.getByText('XL-ITS-200 产品白皮书')).toBeInTheDocument();
    expect(screen.getByText('白皮书')).toBeInTheDocument();
    expect(screen.getByText('V2.1')).toBeInTheDocument();
    expect(screen.getByText('2.00 MB')).toBeInTheDocument();

    const link = screen.getByRole('link', { name: '下载 XL-ITS-200 产品白皮书' });
    expect(link).toHaveAttribute('href', '/uploads/product-docs/whitepaper.pdf');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('外链地址原样使用，分类未知时回退原文，无版本/大小则不展示', () => {
    render(
      <ProductDocuments
        documents={[
          {
            ...baseDoc,
            id: 2,
            title: '第三方规格书',
            fileName: 'external.pdf',
            fileUrl: 'https://cdn.example.com/external.pdf',
            fileSize: 0,
            category: 'unknown-category' as ProductDocumentPublic['category'],
            version: null,
            sortOrder: 2,
          },
        ]}
      />,
    );

    const link = screen.getByRole('link', { name: '下载 第三方规格书' });
    expect(link).toHaveAttribute('href', 'https://cdn.example.com/external.pdf');
    expect(screen.getByText('unknown-category')).toBeInTheDocument();
    // 未提供版本号与外链（size=0）时不渲染对应信息
    expect(screen.queryByText(/^V/)).not.toBeInTheDocument();
    expect(screen.queryByText(/MB|KB| B$/)).not.toBeInTheDocument();
  });

  it('按 sortOrder 升序展示，且缺少 fileUrl 的脏数据被忽略', () => {
    render(
      <ProductDocuments
        documents={[
          { ...baseDoc, id: 3, title: '第二份', sortOrder: 2, fileUrl: '/uploads/b.pdf' },
          { ...baseDoc, id: 4, title: '无文件', sortOrder: 3, fileUrl: '' },
          { ...baseDoc, id: 5, title: '第一份', sortOrder: 1, fileUrl: '/uploads/a.pdf' },
        ]}
      />,
    );

    const links = screen.getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/uploads/a.pdf', '/uploads/b.pdf']);
    expect(screen.queryByText('无文件')).not.toBeInTheDocument();
  });
});
