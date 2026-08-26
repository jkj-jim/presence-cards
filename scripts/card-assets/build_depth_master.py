#!/usr/bin/env python3
"""流水线第③步：把 Depth Anything V2 的原始深度推导成 RGBA 深度母版。

通道契约与算法参数见 docs/卡片深度母版生成流程.md，不要擅自改动：
    R = 原始深度
    G = 15×15 椭圆核膨胀
    B = 37×37 椭圆核膨胀
    A = (膨胀37 − 腐蚀37) 经 7×7 高斯模糊

已验证：对现有六张卡片，本脚本从母版的 R 通道出发能逐字节复现原母版。
"""
from __future__ import annotations

import argparse
from pathlib import Path

import cv2
import numpy as np
from PIL import Image


def build_depth_master(raw_path: Path, output_path: Path) -> None:
    raw = np.asarray(Image.open(raw_path).convert("L"), dtype=np.uint8)

    kernel_15 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15))
    kernel_37 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (37, 37))

    foreground_15 = cv2.dilate(raw, kernel_15)
    foreground_37 = cv2.dilate(raw, kernel_37)
    background_37 = cv2.erode(raw, kernel_37)

    # cv2.subtract 是饱和减法；uint8 不会向下溢出。
    edge_risk = cv2.subtract(foreground_37, background_37)
    edge_risk = cv2.GaussianBlur(edge_risk, (7, 7), 0)

    rgba = np.stack([raw, foreground_15, foreground_37, edge_risk], axis=-1)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(rgba, "RGBA").save(output_path, optimize=True)

    print(
        f"{raw_path.name} -> {output_path} "
        f"shape={rgba.shape} edge_p95={np.percentile(edge_risk, 95):.0f}"
    )


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("input", type=Path, help="原始深度 PNG 或其目录")
    parser.add_argument("output", type=Path, help="输出 RGBA PNG 或其目录")
    args = parser.parse_args()

    if args.input.is_file():
        build_depth_master(args.input, args.output)
        return

    raw_paths = sorted(args.input.glob("*.png"))
    if not raw_paths:
        raise SystemExit(f"没有原始深度 PNG：{args.input}")

    for raw_path in raw_paths:
        build_depth_master(raw_path, args.output / raw_path.name)


if __name__ == "__main__":
    main()
