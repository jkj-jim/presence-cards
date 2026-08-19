# 卡片源素材

这里保存不可被前端直接引用的母版素材。源图只用于重新导出，不进入网站下载路径。

## 目录

- `front/*.jpeg`：6 张当下卡正面母版，统一为 `941 × 1672`。
- `back/aperture-v1.png`：已确认卡背母版，原始尺寸为 `941 × 1671`；线上版本导出时统一到 `941 × 1672`。

## 线上产物

- `public/cards/front/full/*.webp`：3D 大图和全屏查看，WebP quality 92，宽 941。
- `public/cards/front/thumb/*.webp`：画廊缩略图，WebP quality 82，宽 480。
- `public/cards/back/aperture-v1.webp`：抽卡初始态与卡片背面，WebP quality 88，`941 × 1672`。

线上产物提交进仓库，发布构建不依赖本机图片工具。新增或替换卡片时，同时更新 `content/cards.ts`。

不要在正面图上额外烘焙网站金边、阴影、高光或 3D 透视；这些效果由 Three.js 实时生成。
