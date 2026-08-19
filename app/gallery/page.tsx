import { GalleryFlow } from "./gallery-flow";

// 画廊没有任何请求期数据，明确声明静态渲染，静态导出时才会被预渲染成 HTML。
export const dynamic = "force-static";

export default function GalleryPage() {
  return <GalleryFlow />;
}

