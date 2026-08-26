#!/usr/bin/env node
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { access, mkdir, readdir, readFile } from "node:fs/promises";
import { basename, extname, join, resolve } from "node:path";
import { promisify } from "node:util";
import sharp from "sharp";

// 流水线第②③步：JPEG 正面母版 → Depth Anything V2 原始深度 → RGBA 深度母版。
// 规格、模型版本和一次性环境准备见 docs/卡片深度母版生成流程.md。
//
// 这一步刻意和 build-card-assets.mjs 分开：它需要 Python、torch 和 372MB
// checkpoint，而母版是提交进仓库的，所以日常构建和 CI 都不需要这套环境。
const run = promisify(execFile);

const FRONT_DIR = "assets/source/cards/front";
const RAW_DIR = ".cache/card-depth/raw";
const MASTER_DIR = "assets/source/cards/depth";
const INPUT_SIZE = "1000";
const ENCODER = "vitb";
const CHECKPOINT_SHA256 =
  "0d2b7002e62d39d655571c371333340bd88f67ab95050c03591555aa05645328";

const args = process.argv.slice(2);
const only = args
  .find((item) => item.startsWith("--only="))
  ?.split("=")[1]
  ?.split(",")
  .filter(Boolean);

// 默认放在项目的同级目录：约 1.1GB 的第三方工具和模型，放在仓库外面就不需要
// .gitignore 规则，也不会被 git clean -xdf 误删；同时紧挨着项目，肉眼可见、
// 便于日后一并清理——比藏在 ~/Library 深处好维护。
const DEFAULT_TOOL_DIR = resolve(process.cwd(), "../depth-anything-v2");

const toolDir = process.env.DEPTH_TOOL_DIR ?? DEFAULT_TOOL_DIR;

// 虚拟环境默认在仓库副本内，但也允许放在别处（用 DEPTH_PYTHON 指到具体的
// python 可执行文件）。
const python = process.env.DEPTH_PYTHON
  ? resolve(process.env.DEPTH_PYTHON)
  : resolve(toolDir, ".venv/bin/python");
const runner = resolve(toolDir, "run.py");
const checkpoint = resolve(toolDir, `checkpoints/depth_anything_v2_${ENCODER}.pth`);

for (const [path, hint] of [
  [runner, "Depth-Anything-V2 仓库副本缺失或不完整"],
  [python, "虚拟环境未创建，或用 DEPTH_PYTHON 指定"],
  [checkpoint, "checkpoint 未下载"],
]) {
  try {
    await access(path);
  } catch {
    console.error(
      `找不到 ${path}\n  （${hint}）\n` +
        `  工具目录：${toolDir}${process.env.DEPTH_TOOL_DIR ? "（来自 DEPTH_TOOL_DIR）" : "（默认位置）"}\n` +
        `  首次使用请按 docs/卡片深度母版生成流程.md 的「一次性环境准备」配置。`,
    );
    process.exit(1);
  }
}

// 换个 checkpoint 就会悄悄改变全部深度值，而产物看起来依然"正常"，
// 所以每次都校验，别指望肉眼发现。
const digest = createHash("sha256")
  .update(await readFile(checkpoint))
  .digest("hex");
if (digest !== CHECKPOINT_SHA256) {
  console.error(
    `checkpoint 校验失败：\n  期望 ${CHECKPOINT_SHA256}\n  实际 ${digest}\n` +
      `${checkpoint} 不是已验证的 ${ENCODER} 权重，产出的深度会和现有卡片不一致。`,
  );
  process.exit(1);
}

// /tmp 会被系统清理，不适合长期依赖。
if (/^\/(private\/)?tmp\//.test(toolDir)) {
  console.warn(
    `⚠ DEPTH_TOOL_DIR 位于 ${toolDir}，系统可能随时清理。\n` +
      `  建议移到稳定目录（约 1GB），见 docs/卡片深度母版生成流程.md。\n`,
  );
}

const fronts = (await readdir(FRONT_DIR))
  .filter((name) => !name.startsWith(".") && extname(name))
  .map((name) => ({ id: basename(name, extname(name)), path: resolve(FRONT_DIR, name) }))
  .filter((entry) => !only || only.includes(entry.id))
  .sort((left, right) => left.id.localeCompare(right.id));

if (!fronts.length) {
  console.error(only ? `没有匹配的正面母版：${only.join(", ")}` : `${FRONT_DIR} 是空的`);
  process.exit(1);
}

// 重算会覆盖经 /depth-lab 目视验收过的基线。其中 accept-act 和 observe 当初是用
// 线上 q90 WebP 而非 JPEG 母版生成的，重算必然与现状不同（详见文档同名小节）。
// 所以全量重算必须显式要求，不能是省略参数时的默认行为。
if (!only && !args.includes("--all")) {
  console.error(
    `拒绝执行：未指定 --only，会重算并覆盖全部 ${fronts.length} 张母版。\n\n` +
      `  处理新卡：  npm run build:depth-masters -- --only=<id>\n` +
      `  确实要全量重算：  npm run build:depth-masters -- --all\n\n` +
      `现有母版是经 /depth-lab 目视验收过的基线，重新推理不保证比特级一致。`,
  );
  process.exit(1);
}

await mkdir(RAW_DIR, { recursive: true });
await mkdir(MASTER_DIR, { recursive: true });

// 逐张送进 run.py 而不是直接传目录：官方脚本会推理目录下的所有文件，
// 逐张调用才能精确控制本次要重算哪些卡片。
console.log(`[②] Depth Anything V2 ${ENCODER} · input-size ${INPUT_SIZE}`);
for (const front of fronts) {
  await run(
    python,
    [
      runner,
      "--encoder", ENCODER,
      "--img-path", front.path,
      "--outdir", resolve(RAW_DIR),
      "--input-size", INPUT_SIZE,
      "--pred-only",
      "--grayscale",
    ],
    { cwd: toolDir },
  );
  console.log(`  ${front.id}`);
}

console.log(`\n[③] 推导 RGBA 母版`);
for (const front of fronts) {
  const { stdout } = await run(python, [
    resolve("scripts/card-assets/build_depth_master.py"),
    resolve(RAW_DIR, `${front.id}.png`),
    resolve(MASTER_DIR, `${front.id}.png`),
  ]);
  process.stdout.write(`  ${stdout.trim().split("\n").pop()}\n`);
}

// docs/卡片深度母版生成流程.md「最小验收」的 1–4 条，能脚本化的都在这里跑掉。
// 第 6 条（拖到极限角度目测）无法自动化，仍需人工在 /depth-lab 确认。
console.log(`\n[验收]`);
let failed = 0;
for (const front of fronts) {
  const source = await sharp(front.path).metadata();
  const { data, info } = await sharp(join(MASTER_DIR, `${front.id}.png`))
    .raw()
    .toBuffer({ resolveWithObject: true });

  const problems = [];
  if (info.width !== source.width || info.height !== source.height) {
    problems.push(`尺寸 ${info.width}×${info.height} ≠ 母版 ${source.width}×${source.height}`);
  }
  if (info.channels !== 4) problems.push(`${info.channels} 通道，应为 RGBA 4 通道`);

  if (info.channels === 4) {
    // G、B 是 R 的逐级膨胀，数学上必然逐像素不减。违反即说明通道顺序错了。
    let monotonic = 0;
    for (let index = 0; index < info.width * info.height; index += 1) {
      const at = index * 4;
      if (data[at + 1] < data[at] || data[at + 2] < data[at + 1]) monotonic += 1;
    }
    if (monotonic) problems.push(`${monotonic} 个像素违反 R ≤ G ≤ B`);
  }

  if (problems.length) failed += 1;
  console.log(`  ${front.id.padEnd(14)} ${problems.length ? `❌ ${problems.join("；")}` : "✅"}`);
}

console.log(
  failed
    ? `\n${failed} 张未通过验收，先不要提交。`
    : `\n全部通过。接着跑：npm run build:assets -- --kind=depth${only ? ` --only=${only.join(",")}` : ""}` +
        `\n仍需在 /depth-lab 拖到极限角度目测一遍——单目深度对新构图的语义判断无法只靠脚本验收。`,
);
process.exit(failed ? 1 : 0);
