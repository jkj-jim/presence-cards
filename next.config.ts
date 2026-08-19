import type { NextConfig } from "next";

// 纯静态发布（Surge.sh、GitHub Pages 等）用 STATIC_EXPORT=1 构建，把整站预渲染成
// dist/client 下的静态 HTML；不带这个环境变量时保持默认的 Cloudflare Worker 构建。
const staticExport = process.env.STATIC_EXPORT === "1";

const nextConfig: NextConfig = staticExport
  ? {
      output: "export",
      // 静态主机没有图片优化端点，页面里的 next/image 已全部使用 unoptimized。
      images: { unoptimized: true },
    }
  : {};

export default nextConfig;
