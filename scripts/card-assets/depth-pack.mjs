import sharp from "sharp";

// 深度母版的 RGBA 通道契约见 docs/卡片深度母版生成流程.md：
//   R = 原始深度（Depth Anything V2 输出，值越大越靠近观察者）
//   G = 15×15 椭圆核膨胀的小范围前景扩张  —— 当前 shader 不读取
//   B = 37×37 椭圆核膨胀的大范围前景扩张
//   A = 边缘风险（膨胀37 − 腐蚀37，再 7×7 高斯模糊）
//
// 注意腐蚀结果只参与计算 A，不单独占一个通道。已用现有六张母版验证：
// 全图逐像素满足 G ≥ R 且 B ≥ G，符合膨胀的数学性质。
//
// 线上 shader 只用 R、B、A 三路，G 是死重。重排成 RGB 后既省掉一个通道，
// 也让产物能用无 alpha 的 WebP 编码。打包只负责通道重排，编码交给
// encode.mjs —— 两件事分开，不互相耦合。
export const DEPTH_CHANNEL_MAP = [
  { from: 0, to: 0, name: "原始深度" },
  { from: 2, to: 1, name: "37px 前景扩张" },
  { from: 3, to: 2, name: "边缘风险" },
];

export async function packDepthMaster(masterPath) {
  const { data, info } = await sharp(masterPath)
    .raw()
    .toBuffer({ resolveWithObject: true });

  if (info.channels !== 4) {
    throw new Error(
      `深度母版必须是 RGBA 四通道，${masterPath} 实际为 ${info.channels} 通道`,
    );
  }

  const pixels = info.width * info.height;
  const packed = Buffer.allocUnsafe(pixels * 3);

  for (let index = 0; index < pixels; index += 1) {
    const from = index * 4;
    const to = index * 3;
    for (const channel of DEPTH_CHANNEL_MAP) {
      packed[to + channel.to] = data[from + channel.from];
    }
  }

  return {
    data: packed,
    raw: { width: info.width, height: info.height, channels: 3 },
  };
}
