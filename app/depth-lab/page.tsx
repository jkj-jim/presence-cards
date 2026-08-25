import type { Metadata } from "next";
import { DepthLabEntry } from "./depth-lab-entry";

export const metadata: Metadata = {
  title: "V2 重投影细化实验 · 当下卡",
  description: "当下卡 V2 单图深度重投影的亚像素与局部拉伸保护实验。",
  robots: { index: false, follow: false },
};

export default function DepthLabPage() {
  return <DepthLabEntry />;
}
