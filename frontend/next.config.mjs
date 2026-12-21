/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // 生产构建输出 standalone 模式，生成最小化独立运行包
  output: 'standalone',
  images: {
    formats: ['image/avif', 'image/webp'],
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'trae-api-cn.mchost.guru',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'source.unsplash.com',
        port: '',
        pathname: '/**',
      },
    ],
    // 产品图为本地生成的 SVG 插画，需允许 SVG 通过 next/image 渲染
    dangerouslyAllowSVG: true,
    contentDispositionType: 'inline',
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
  },
  // 生产环境压缩
  poweredByHeader: false,
  compress: true,
  // 代理 /uploads 和 /api 到后端，避免跨域 + 提供同源默认回退
  async rewrites() {
    // 代理目标（后端地址）：优先服务端专用 API_INTERNAL_BASE（Docker 下为 http://backend:3001），
    // 其次兼容 NEXT_PUBLIC_API_BASE，最后回退本机 127.0.0.1:3001。
    // 注意：rewrites 在 next build 时求值并写入产物，Docker 镜像必须在构建时传入 API_INTERNAL_BASE。
    const envVal = process.env.API_INTERNAL_BASE || process.env.NEXT_PUBLIC_API_BASE || '';
    // 支持格式：
    //   - http://backend:3001/api → 解析为 http://backend:3001
    //   - http://backend:3001     → 直接使用
    //   - 空 / 未设置              → 默认 http://127.0.0.1:3001
    const upstream = envVal ? envVal.trim().replace(/\/api\/?$/, '').replace(/\/$/, '') : '';
    const target = upstream || 'http://127.0.0.1:3001';
    return [
      {
        source: '/api/:path*',
        destination: `${target}/api/:path*`,
      },
      {
        source: '/uploads/:path*',
        destination: `${target}/uploads/:path*`,
      },
    ];
  },
};

export default nextConfig;
