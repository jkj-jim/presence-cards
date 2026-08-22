import type { Metadata } from "next";
import { GalleryEntry } from "./gallery-entry";

// 画廊没有任何请求期数据，明确声明静态渲染，静态导出时才会被预渲染成 HTML。
export const dynamic = "force-static";

export const metadata: Metadata = {
  title: "流动画廊 · 当下卡",
  description: "在持续流动的当下卡画廊中浏览并打开每一张卡。",
  alternates: { canonical: "/gallery" },
  openGraph: {
    url: "/gallery",
    title: "流动画廊 · 当下卡",
    description: "在持续流动的当下卡画廊中浏览并打开每一张卡。",
    images: [{ url: "/og.png", width: 1200, height: 630 }],
  },
  twitter: {
    title: "流动画廊 · 当下卡",
    description: "在持续流动的当下卡画廊中浏览并打开每一张卡。",
    images: ["/og.png"],
  },
};

export default function GalleryPage() {
  return <GalleryEntry />;
}
