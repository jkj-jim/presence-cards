# 当下卡 / Presence Cards

一个围绕“活在当下”的响应式卡片网站。访问者通过带仪式感的抽卡过程与一张当下卡相遇，也可以进入画廊安静地浏览全部卡片。

第一版已经完成：随机抽卡、跨页状态恢复、Three.js 卡片、程序化氛围背景、流动画廊、可分享的卡片查看状态、主题加载／重试和 WebGL 静态降级均已接通。少量卡片使用无缝循环；卡片超过 60 张时自动切换为窗口化轨道和有界图片／纹理缓存。

## 项目入口

- [整体网站设计与开发规格](docs/整体网站设计与开发规格.md)：产品流程、页面结构、视觉系统、性能策略与验收标准
- [卡片内容注册表](content/cards.ts)：页面使用的卡片 ID、图片路径和替代文本
- [3D 卡片实现](app/three-card.tsx)：已确认的实体厚度、光照、跟手和翻转基线
- [素材说明](assets/source/cards/README.md)：源文件、线上 WebP 与新增素材规则
- [协作约束](AGENTS.md)：项目边界、事实入口和后续实施规则

## 本地运行

需要 Node.js `>=22.13.0`。

```bash
npm install
npm run dev
```

开发地址为 `http://localhost:3001/`。

## 验证

```bash
npm run lint
npm test
```

`npm test` 会先执行生产构建，再检查服务端渲染出的关键页面结构和素材路径。

## 静态发布（Surge.sh）

`STATIC_EXPORT=1` 会让 vinext 用 `output: "export"` 把整站预渲染成静态文件，产物在 `dist/client/`，
只包含 HTML、JS、CSS、字体和图片，不需要任何服务端。

```bash
npm run build:static
npm run preview:static
```

`npm run preview:static` 在 `http://localhost:4173/` 按 Surge 的路径规则（精确文件 → `<path>.html` →
`<path>/index.html` → `404.html`）预览产物。

发布前先执行一次 `surge login`，然后：

```bash
npm run deploy:surge
```

默认域名是 `presence-cards.surge.sh`。换域名时同时设置部署目标和社交分享绝对地址：

```bash
SURGE_DOMAIN=your-name.surge.sh \
NEXT_PUBLIC_SITE_URL=https://your-name.surge.sh \
npm run deploy:surge
```

Surge 会自动为 `gallery.html` 提供 `/gallery` clean URL，并为静态资源应用带 ETag 的 Lucid Caching，不需要在项目里维护另一套缓存头配置。
静态产物里的资源路径都是根路径绝对地址，所以只能发布在域名根目录，不能放在子路径下。

不带 `STATIC_EXPORT=1` 的 `npm run build` 仍然产出原来的 Cloudflare Worker 构建，两条发布路径互不影响。

## 第一版边界

第一版是可静态发布的纯前端网站，只包含抽卡、大图展示和画廊。不包含账户、收藏、卡片解读、后台、数据库或塔罗占卜功能。
