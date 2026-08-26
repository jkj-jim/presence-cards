# 深度中间产物（历史留存）

这里的文件**不进线上下载路径**，只作为参照和复现依据保留。

- `*.png`：2026-08-24 那批 Depth Anything V2 的原始深度输出（灰度）。
  日常流程的原始深度写在 `.cache/card-depth/raw/`，不提交；这批是当初做出
  现有六张母版时的实际输入，留作对照。

  注意 `accept-act.png` 和 `observe.png` 当时是喂 `public/cards/front/full/*.webp`
  跑出来的，不是 JPEG 母版。详见 `docs/卡片深度母版生成流程.md` 的
  「已有基线：两张卡的输入格式与本流程不同」。

- `da3/*.png`：Depth Anything 3 的对比实验产出，未被采用。

`/depth-lab` 实验页现在直接读线上产物 `public/cards/depth/*.webp`，不再需要
`public/` 下另存一份 RGBA PNG（那 6 张合计 3.7MB，留着等于每次部署都推上 surge）。
它们与 `assets/source/cards/depth/*.png` 逐字节相同，已删除。
