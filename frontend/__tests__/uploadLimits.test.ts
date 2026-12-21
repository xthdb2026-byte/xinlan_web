import {
  MAX_IMAGE_SIZE_BYTES,
  MAX_DOCUMENT_SIZE_BYTES,
  IMAGE_SIZE_LABEL,
  DOCUMENT_SIZE_LABEL,
  IMAGE_ACCEPT,
  DOCUMENT_ACCEPT,
  LOGO_ACCEPT,
  validateImageFile,
  validateDocumentFile,
  formatFileSize,
} from '@/lib/upload';

function makeFile(name: string, size: number, type: string): File {
  const file = new File([new Uint8Array(1)], name, { type });
  // 避免真实分配数 MB 内存：直接改写 size 只读属性
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

describe('上传限制常量', () => {
  it('图片 5MB / 文档 50MB', () => {
    expect(MAX_IMAGE_SIZE_BYTES).toBe(5 * 1024 * 1024);
    expect(MAX_DOCUMENT_SIZE_BYTES).toBe(50 * 1024 * 1024);
    expect(IMAGE_SIZE_LABEL).toBe('5MB');
    expect(DOCUMENT_SIZE_LABEL).toBe('50MB');
  });

  it('accept 列表包含后端允许的类型', () => {
    expect(IMAGE_ACCEPT).toContain('image/png');
    expect(IMAGE_ACCEPT).toContain('.webp');
    expect(LOGO_ACCEPT).toContain('image/svg+xml');
    expect(DOCUMENT_ACCEPT).toContain('.pdf');
    expect(DOCUMENT_ACCEPT).toContain('.docx');
  });
});

describe('validateImageFile', () => {
  it('恰好 5MB 通过，超过 1 字节即提示超限', () => {
    expect(validateImageFile(makeFile('a.png', MAX_IMAGE_SIZE_BYTES, 'image/png'))).toBeNull();
    const message = validateImageFile(makeFile('big.png', MAX_IMAGE_SIZE_BYTES + 1, 'image/png'));
    expect(message).toContain('big.png');
    expect(message).toContain('5MB');
    expect(message).toContain('超过');
  });

  it('不支持的格式被拒绝', () => {
    const message = validateImageFile(makeFile('a.bmp', 1024, 'image/bmp'));
    expect(message).toContain('格式不支持');
  });

  it('Logo 允许 svg，媒体库默认不允许', () => {
    const svg = makeFile('logo.svg', 2048, 'image/svg+xml');
    expect(validateImageFile(svg)).toContain('格式不支持');
    expect(validateImageFile(svg, { allowSvg: true })).toBeNull();
  });
});

describe('validateDocumentFile', () => {
  it('50MB 内通过，超过上限提示 50MB', () => {
    expect(validateDocumentFile(makeFile('manual.pdf', MAX_DOCUMENT_SIZE_BYTES, 'application/pdf'))).toBeNull();
    const message = validateDocumentFile(
      makeFile('manual.pdf', MAX_DOCUMENT_SIZE_BYTES + 1, 'application/pdf'),
    );
    expect(message).toContain('50MB');
    expect(message).toContain('超过');
  });

  it('仅接受文档扩展名', () => {
    expect(validateDocumentFile(makeFile('a.docx', 1024, ''))).toBeNull();
    expect(validateDocumentFile(makeFile('a.exe', 1024, ''))).toContain('格式不支持');
  });
});

describe('formatFileSize', () => {
  it('按量级输出可读单位', () => {
    expect(formatFileSize(512)).toBe('512 B');
    expect(formatFileSize(2048)).toBe('2.0 KB');
    expect(formatFileSize(5 * 1024 * 1024)).toBe('5.00 MB');
  });
});
