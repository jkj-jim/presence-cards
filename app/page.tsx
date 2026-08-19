"use client";

import { Atmosphere } from "@/app/atmosphere";
import { CARD_BACK, cards } from "@/content/cards";
import Link from "next/link";
import { lazy, Suspense, useEffect, useRef, useState } from "react";

const ThreeCard = lazy(async () => {
  const loaded = await import("./three-card");
  return { default: loaded.ThreeCard };
});

type DrawPhase = "ready" | "returning" | "revealing" | "settled";

function useReducedMotion() {
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  return reduced;
}

function preloadImage(src: string) {
  return new Promise<void>((resolve) => {
    const image = new Image();
    image.onload = () => resolve();
    image.onerror = () => resolve();
    image.src = src;
    if (image.complete) resolve();
  });
}

function chooseNextCard(current: number) {
  if (cards.length < 2) return current;
  let next = Math.floor(Math.random() * cards.length);
  while (next === current) next = Math.floor(Math.random() * cards.length);
  return next;
}

export default function Home() {
  const [cardIndex, setCardIndex] = useState(0);
  const [frontVisible, setFrontVisible] = useState(false);
  const [flipTurns, setFlipTurns] = useState(1);
  const [phase, setPhase] = useState<DrawPhase>("ready");
  const reducedMotion = useReducedMotion();
  const sequenceRef = useRef(0);
  const card = cards[cardIndex];
  const moving = phase === "returning" || phase === "revealing";

  useEffect(() => {
    void preloadImage(card.src);
  }, [card.src]);

  useEffect(() => {
    const preloadTimer = window.setTimeout(() => {
      cards.slice(0, 15).forEach((galleryCard) => {
        void preloadImage(galleryCard.thumbnailSrc);
      });
    }, 900);

    return () => window.clearTimeout(preloadTimer);
  }, []);

  useEffect(() => {
    return () => {
      sequenceRef.current += 1;
    };
  }, []);

  const wait = (duration: number) =>
    new Promise<void>((resolve) => window.setTimeout(resolve, duration));

  const drawCard = async () => {
    if (moving) return;
    const sequence = sequenceRef.current + 1;
    sequenceRef.current = sequence;
    const flipDuration = reducedMotion ? 20 : 1500;

    if (phase === "settled") {
      const nextIndex = chooseNextCard(cardIndex);
      const nextImage = preloadImage(cards[nextIndex].src);
      setPhase("returning");
      setFlipTurns((current) => current + 1);
      await Promise.all([wait(flipDuration), nextImage]);
      if (sequenceRef.current !== sequence) return;

      setFrontVisible(false);
      setCardIndex(nextIndex);
      await wait(reducedMotion ? 20 : 140);
      if (sequenceRef.current !== sequence) return;
    }

    setPhase("revealing");
    setFlipTurns((current) => current + 1);
    await wait(flipDuration);
    if (sequenceRef.current !== sequence) return;
    setFrontVisible(true);
    setPhase("settled");
  };

  return (
    <main className="draw-page">
      <Atmosphere />

      <header className="site-nav">
        <Link className="brand-mark" href="/" aria-label="当下卡首页">
          <span>当下卡</span>
          <small>PRESENCE CARDS</small>
        </Link>
        <Link className="nav-link" href="/gallery/">
          浏览全部
          <span aria-hidden="true">↗</span>
        </Link>
      </header>

      <section className="draw-ritual" aria-labelledby="draw-title">
        <div className="draw-copy">
          <p>RETURN TO NOW</p>
          <h1 id="draw-title">停一下，抽一张当下卡</h1>
        </div>

        <div className={`ritual-stage is-${phase}`}>
          <span className="ritual-orbit orbit-one" aria-hidden="true" />
          <span className="ritual-orbit orbit-two" aria-hidden="true" />
          <span className="ritual-orbit orbit-three" aria-hidden="true" />
          <div className="three-stage">
            <Suspense
              fallback={
                <div
                  className="three-card-loading is-card-back"
                  role="img"
                  aria-label={CARD_BACK.alt}
                  style={{ backgroundImage: `url(${CARD_BACK.src})` }}
                />
              }
            >
              <ThreeCard
                frontSrc={card.src}
                frontAlt={card.alt}
                frontVisible={frontVisible}
                flipTurns={flipTurns}
                flipping={moving}
                reducedMotion={reducedMotion}
                onFlip={drawCard}
                interactionLabel={
                  phase === "ready" ? "抽一张当下卡" : "再抽一张当下卡"
                }
              />
            </Suspense>
          </div>
        </div>

        <div className="draw-actions">
          <button
            type="button"
            className="draw-button"
            onClick={drawCard}
            disabled={moving}
          >
            <span>{phase === "ready" ? "抽一张" : "再抽一张"}</span>
            <i aria-hidden="true" />
          </button>
          <p aria-live="polite">
            {moving
              ? phase === "returning"
                ? "让卡片回到暗处"
                : "让这一刻显现"
              : phase === "settled"
                ? "移动光标或拖动卡片 · 此刻已展开"
                : "轻触抽卡 · 拖动卡片可以旋转"}
          </p>
        </div>
      </section>
    </main>
  );
}
