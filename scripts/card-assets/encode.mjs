import sharp from "sharp";

// 全站唯一的 WebP 编码出口。四种产物用的是同一套 libwebp 编码，只是参数不同，
// 不存在第二套压缩逻辑。规格来源见 assets/source/cards/README.md 与
// docs/整体网站设计与开发规格.md。
//
// effort 统一钉死在 6：sharp 的默认值随版本可能变化，钉死才能保证同一份母版
// 在任何机器上产出同样的字节。正面大图相比历史产物（sharp 默认 effort）因此
// 会小约 4%，画质目标 quality 不变。
const EFFORT = 6;

// 缩放核选 lanczos2 而不是 sharp 默认的 lanczos3：实测 lanczos3 比历史上用的
// cwebp -m 6 大 10.8%，lanczos2 只差 3.3% 且逐像素差异最接近（2.50 vs 3.01）。
// 用它换掉 cwebp 这个 Homebrew 系统依赖，整条流水线只剩 sharp 一个依赖。
const RESIZE_KERNEL = "lanczos2";

export const PRESETS = {
  full: { width: 941, height: 1672, quality: 90 },
  thumb: { width: 480, height: 853, quality: 82 },
  back: { width: 941, height: 1672, quality: 88 },
  // 深度图是数据不是图像：量化误差会直接变成视差位移误差，所以比画面素材
  // 高一档。实测 q92 往返后最大位移误差 1.9px / 941px，肉眼不可见。
  depth: { width: 941, height: 1672, quality: 92 },
};

// 画面素材保留母版的 ICC；深度图是数据通道，带上色彩配置反而会被解码端误用。
const KEEP_ICC = new Set(["full", "thumb", "back"]);

// input：母版文件的 Buffer，或 { data, raw: { width, height, channels } } 形式的
// 裸像素（深度图打包后走这条）。
export async function encodeWebp(input, presetName) {
  const preset = PRESETS[presetName];
  if (!preset) throw new Error(`Unknown preset: ${presetName}`);

  let pipeline = input?.raw
    ? sharp(input.data, { raw: input.raw })
    : sharp(input);
  const { width, height } = await pipeline.metadata();

  // 尺寸已经吻合时不做缩放，避免多一次无谓重采样改变字节。
  if (width !== preset.width || height !== preset.height) {
    pipeline = pipeline.resize({
      width: preset.width,
      height: preset.height,
      fit: "fill",
      kernel: RESIZE_KERNEL,
    });
  }

  if (KEEP_ICC.has(presetName)) pipeline = pipeline.keepIccProfile();

  return pipeline.webp({ quality: preset.quality, effort: EFFORT }).toBuffer();
}
