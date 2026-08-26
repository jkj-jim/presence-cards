"use client";

import { cards, type PresenceCardId } from "@/content/cards";
import { useRef, useState } from "react";
import { DepthParallaxCard, type SharedPointer } from "./depth-parallax-card";
import styles from "./depth-lab.module.css";

const PILOT_ORDER = [
  "freedom",
  "say-yes",
  "senses",
  "observe",
  "accept-act",
] as const satisfies readonly PresenceCardId[];

type PilotCardId = (typeof PILOT_ORDER)[number];

// 直接复用线上产物，不再单独带一份 RGBA PNG 母版：那 6 张合计 3.7MB，实验页
// 一留就等于每次部署都把它们推到 surge。产物是 RGB 三通道，通道映射见
// docs/卡片深度母版生成流程.md 的「与第⑤步的衔接」。
const V2_OCCLUSION_ASSETS: Record<(typeof PILOT_ORDER)[number], string> = {
  freedom: "/cards/depth/freedom.webp",
  "say-yes": "/cards/depth/say-yes.webp",
  senses: "/cards/depth/senses.webp",
  observe: "/cards/depth/observe.webp",
  "accept-act": "/cards/depth/accept-act.webp",
};

const PICKER_LABELS: Record<PilotCardId, string> = {
  freedom: "鱼 · 遮挡",
  "say-yes": "花 · 细节",
  senses: "静物 · 多层",
  observe: "人物 · 轮廓",
  "accept-act": "器物 · 结构",
};

const pilotCards = PILOT_ORDER.map((id) => {
  const card = cards.find((candidate) => candidate.id === id);
  if (!card) throw new Error(`Missing pilot card: ${id}`);
  return {
    ...card,
    id,
    v2OcclusionSrc: V2_OCCLUSION_ASSETS[id],
  };
});

const variants = [
  {
    id: "current",
    index: "A",
    title: "当前完整卡片",
    note: "无自发光 · 粗糙 0.70 · 清漆 0.12",
  },
  {
    id: "clarity",
    index: "B",
    title: "视差优先调校",
    note: "自发光 0.24 · 粗糙 0.82 · 清漆 0.06",
  },
  {
    id: "clarity-matte",
    index: "B″",
    title: "视差优先 · 去漆面",
    note: "自发光 0.24 · 粗糙 0.88 · 清漆 0.03",
  },
] as const;

export function DepthLabEntry() {
  const [selectedId, setSelectedId] = useState<PilotCardId>("senses");
  const [intensity, setIntensity] = useState(68);
  const pointerRef = useRef<SharedPointer>({ x: 0, y: 0, active: false });
  const selectedCard =
    pilotCards.find((card) => card.id === selectedId) ?? pilotCards[0];

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <div className={styles.topline}>
          <a className={styles.backLink} href="/">
            ← 返回抽卡
          </a>
          <span>DEPTH LAB · FINAL</span>
        </div>

        <div className={styles.intro}>
          <div>
            <p className={styles.eyebrow}>方案 1 · 完整效果对比</p>
            <h1>整卡质感与内部视差，哪一个应该更突出</h1>
            <p>
              三张卡共享同一拖动输入、同一套整卡旋转（±18° / ±12°）和同一份视差；
              差别只在卡面材质。B″ 与 B 的亮度完全一致，只砍掉清漆层的反光。
            </p>
          </div>

          <div className={styles.controls} aria-label="实验控制">
            <div className={styles.cardPicker} aria-label="选择测试卡片">
              {pilotCards.map((card) => (
                <button
                  key={card.id}
                  type="button"
                  className={card.id === selectedCard.id ? styles.active : ""}
                  aria-pressed={card.id === selectedCard.id}
                  onClick={() => setSelectedId(card.id)}
                >
                  {PICKER_LABELS[card.id]}
                </button>
              ))}
            </div>

            <label className={styles.intensityControl}>
              <span>
                视差强度 <output>{intensity}</output>
              </span>
              <input
                type="range"
                min="0"
                max="100"
                value={intensity}
                onChange={(event) => setIntensity(Number(event.target.value))}
              />
            </label>
          </div>
        </div>
      </header>

      <section
        className={`${styles.grid} ${styles.compareGrid}`}
        aria-label="方案 1 三种完整卡片效果对比"
      >
        {variants.map((variant) => (
          <article className={styles.variant} key={variant.id}>
            <div className={styles.variantHeading}>
              <span>{variant.index}</span>
              <div>
                <h2>{variant.title}</h2>
                <p>{variant.note}</p>
              </div>
            </div>

            <DepthParallaxCard
              key={`${variant.id}-${selectedCard.id}`}
              frontSrc={selectedCard.src}
              occlusionSrc={selectedCard.v2OcclusionSrc}
              alt={selectedCard.alt}
              intensity={intensity / 100}
              presentationMode={variant.id}
              pointerRef={pointerRef}
            />
          </article>
        ))}
      </section>

      <footer className={styles.footer}>
        Depth Anything V2 Base · 方案 1 固定搜索 · 共享拖动对比
      </footer>
    </main>
  );
}
