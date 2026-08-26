#!/usr/bin/env node
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { encodeWebp, PRESETS } from "./card-assets/encode.mjs";
import { packDepthMaster } from "./card-assets/depth-pack.mjs";

// 从母版重新生成全部线上卡片资源。永远从 assets/source/cards/ 出发，
// 绝不拿 public/ 里已经压过的 WebP 二次压缩。
const SOURCE = "assets/source/cards";
const KINDS = {
  full: { from: `${SOURCE}/front`, to: "public/cards/front/full" },
  thumb: { from: `${SOURCE}/front`, to: "public/cards/front/thumb" },
  back: { from: `${SOURCE}/back`, to: "public/cards/back" },
  depth: { from: `${SOURCE}/depth`, to: "public/cards/depth" },
};

const args = process.argv.slice(2);
const flag = (name) =>
  args.find((item) => item.startsWith(`--${name}=`))?.split("=")[1];
const check = args.includes("--check");
const only = flag("only")?.split(",").filter(Boolean);
const kinds = flag("kind")?.split(",").filter(Boolean) ?? Object.keys(KINDS);

async function listMasters(dir) {
  try {
    const entries = await readdir(dir);
    return entries
      .filter((name) => !name.startsWith(".") && extname(name))
      .map((name) => ({ id: basename(name, extname(name)), path: join(dir, name) }))
      .filter((entry) => !only || only.includes(entry.id))
      .sort((left, right) => left.id.localeCompare(right.id));
  } catch {
    return [];
  }
}

async function sizeOf(path) {
  try {
    return (await stat(path)).size;
  } catch {
    return null;
  }
}

const kb = (bytes) => `${(bytes / 1024).toFixed(0)}K`;
let totalBefore = 0;
let totalAfter = 0;
let written = 0;
let missing = 0;

for (const kind of kinds) {
  const config = KINDS[kind];
  if (!config) throw new Error(`Unknown kind: ${kind}`);

  const masters = await listMasters(config.from);
  if (!masters.length) {
    console.log(`\n[${kind}] ${config.from} 没有母版，跳过`);
    missing += 1;
    continue;
  }

  const preset = PRESETS[kind];
  console.log(
    `\n[${kind}] ${masters.length} 张  →  ${config.to}  ` +
      `(${preset.width}×${preset.height}, quality ${preset.quality})`,
  );
  if (!check) await mkdir(config.to, { recursive: true });

  for (const master of masters) {
    // 深度母版先做通道重排，再走和画面素材完全相同的编码出口。
    const input =
      kind === "depth"
        ? await packDepthMaster(master.path)
        : await readFile(master.path);

    const output = await encodeWebp(input, kind);
    const target = join(config.to, `${master.id}.webp`);
    const before = await sizeOf(target);

    totalBefore += before ?? 0;
    totalAfter += output.length;

    const delta =
      before === null
        ? "新增"
        : `${output.length >= before ? "+" : ""}${(((output.length - before) / before) * 100).toFixed(1)}%`;
    console.log(
      `  ${master.id.padEnd(14)} ${(before === null ? "—" : kb(before)).padStart(6)} → ${kb(output.length).padStart(6)}  ${delta}`,
    );

    if (!check) {
      await writeFile(target, output);
      written += 1;
    }
  }
}

console.log(
  `\n合计 ${kb(totalBefore)} → ${kb(totalAfter)}` +
    (totalBefore ? `  (${(((totalAfter - totalBefore) / totalBefore) * 100).toFixed(1)}%)` : ""),
);
console.log(
  check ? "试运行，未写入任何文件（去掉 --check 执行）" : `已写入 ${written} 个文件`,
);
if (missing) {
  console.log(
    `\n注意：有 ${missing} 类母版缺失。深度母版需要本地跑 Depth Anything V2 后` +
      `再推导出 RGBA（腐蚀/膨胀/边缘风险），该步骤尚未接入本流水线。`,
  );
}
