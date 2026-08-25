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

const V2_OCCLUSION_ASSETS: Record<(typeof PILOT_ORDER)[number], string> = {
  freedom: "/depth-lab/freedom-depth-v2-occlusion.png",
  "say-yes": "/depth-lab/say-yes-depth-v2-occlusion.png",
  senses: "/depth-lab/senses-depth-v2-occlusion.png",
  observe: "/depth-lab/observe-depth-v2-occlusion.png",
  "accept-act": "/depth-lab/accept-act-depth-v2-occlusion.png",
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
    note: "整卡 ±18° / ±12° · 当前物理卡面光照",
  },
  {
    id: "clarity",
    index: "B",
    title: "视差优先调校",
    note: "整卡 ±8° / ±5° · 卡面降低物理光照影响",
  },
  {
    id: "depth-light",
    index: "C",
    title: "深度感光",
    note: "整卡 ±18° / ±12° · 光照按深度分层：浮雕 + 投影 + 明暗",
  },
] as const;

export function DepthLabEntry() {
  const [selectedId, setSelectedId] = useState<PilotCardId>("senses");
  const [intensity, setIntensity] = useState(68);
  const [depthLight, setDepthLight] = useState(72);
  const [depthRelief, setDepthRelief] = useState(46);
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
              三张卡共享同一拖动输入；A 保留当前效果，B 降低整卡旋转和卡面光照影响，
              C 保留物理打光但让它按深度分层响应。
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

            <label className={styles.intensityControl}>
              <span>
                C · 深度感光 <output>{depthLight}</output>
              </span>
              <input
                type="range"
                min="0"
                max="100"
                value={depthLight}
                onChange={(event) => setDepthLight(Number(event.target.value))}
              />
            </label>

            <label className={styles.intensityControl}>
              <span>
                C · 浮雕强度 <output>{depthRelief}</output>
              </span>
              <input
                type="range"
                min="0"
                max="100"
                value={depthRelief}
                onChange={(event) => setDepthRelief(Number(event.target.value))}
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
              depthLight={depthLight / 100}
              depthRelief={(depthRelief / 100) * 4}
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
