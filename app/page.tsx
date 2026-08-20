"use client";

import { Atmosphere } from "@/app/atmosphere";
import {
  preloadCardImage,
  preloadCardImages,
} from "@/app/card-image-cache";
import { CARD_BACK, cards } from "@/content/cards";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";

const ThreeCard = lazy(async () => {
  const loaded = await import("./three-card");
  return { default: loaded.ThreeCard };
});

type DrawPhase =
  | "ready"
  | "pressing"
  | "drawing"
  | "returning"
  | "revealing"
  | "settled";

type StoredDrawState = {
  cardId: string;
  frontVisible: boolean;
  flipTurns: number;
  phase: "ready" | "settled";
};

const DRAW_SESSION_KEY = "presence-cards:draw-state:v1";
const GALLERY_PRELOAD_COUNT = 15;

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

function randomCardIndex(exclude?: number) {
  if (cards.length < 2) return 0;

  let next = 0;
  do {
    if (globalThis.crypto?.getRandomValues) {
      const random = new Uint32Array(1);
      globalThis.crypto.getRandomValues(random);
      next = random[0] % cards.length;
    } else {
      next = Math.floor(Math.random() * cards.length);
    }
  } while (next === exclude);

  return next;
}

function readStoredDrawState(): StoredDrawState | null {
  const navigation = performance.getEntriesByType(
    "navigation",
  )[0] as PerformanceNavigationTiming | undefined;

  if (navigation?.type === "reload") {
    try {
      sessionStorage.removeItem(DRAW_SESSION_KEY);
    } catch {
      // 存储不可用时刷新本身已经建立了全新的内存状态。
    }
    return null;
  }

  try {
    const value = sessionStorage.getItem(DRAW_SESSION_KEY);
    if (!value) return null;
    const stored = JSON.parse(value) as Partial<StoredDrawState>;
    if (!cards.some((card) => card.id === stored.cardId)) return null;
    if (stored.phase !== "ready" && stored.phase !== "settled") return null;
    if (typeof stored.frontVisible !== "boolean") return null;
    if (typeof stored.flipTurns !== "number") return null;
    return stored as StoredDrawState;
  } catch {
    try {
      sessionStorage.removeItem(DRAW_SESSION_KEY);
    } catch {
      // 忽略浏览器禁用 sessionStorage 的情况。
    }
    return null;
  }
}

export default function Home() {
  const [cardIndex, setCardIndex] = useState<number | null>(null);
  const [frontVisible, setFrontVisible] = useState(false);
  const [flipTurns, setFlipTurns] = useState(1);
  const [phase, setPhase] = useState<DrawPhase>("ready");
  const [cardReady, setCardReady] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [staticFallback, setStaticFallback] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [routeLeaving, setRouteLeaving] = useState(false);
  const reducedMotion = useReducedMotion();
  const sequenceRef = useRef(0);
  const readyWaitRef = useRef<{ src: string; resolve: () => void } | null>(null);
  const galleryPreloadStartedRef = useRef(false);
  const card = cardIndex === null ? null : cards[cardIndex];
  const moving =
    phase === "pressing" ||
    phase === "drawing" ||
    phase === "returning" ||
    phase === "revealing";

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const stored = readStoredDrawState();
      if (stored) {
        const storedIndex = cards.findIndex((card) => card.id === stored.cardId);
        setCardIndex(storedIndex);
        setFrontVisible(stored.frontVisible);
        setFlipTurns(stored.flipTurns);
        setPhase(stored.phase);
        return;
      }

      setCardIndex(randomCardIndex());
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!card) return;
    void preloadCardImage(card.src, "high").catch(() => {
      setLoadFailed(true);
    });
  }, [card]);

  const preloadGallery = useCallback(() => {
    if (galleryPreloadStartedRef.current) return;
    galleryPreloadStartedRef.current = true;
    void preloadCardImages(
      cards
        .slice(0, Math.min(cards.length, GALLERY_PRELOAD_COUNT))
        .map((galleryCard) => galleryCard.thumbnailSrc),
      "low",
    );
  }, []);

  const navigateFromHome = useCallback(
    (event: ReactMouseEvent<HTMLAnchorElement>, href: string) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      ) {
        return;
      }

      const target = new URL(href, window.location.href);
      if (
        target.pathname === window.location.pathname &&
        target.search === window.location.search
      ) {
        event.preventDefault();
        return;
      }

      event.preventDefault();
      if (href === "/gallery") preloadGallery();
      setRouteLeaving(true);
      window.setTimeout(() => window.location.assign(target.href), 72);
    },
    [preloadGallery],
  );

  useEffect(() => {
    const idleWindow = window as typeof window & {
      requestIdleCallback?: (
        callback: () => void,
        options?: { timeout: number },
      ) => number;
      cancelIdleCallback?: (handle: number) => void;
    };

    if (idleWindow.requestIdleCallback) {
      const handle = idleWindow.requestIdleCallback(preloadGallery, {
        timeout: 2400,
      });
      return () => idleWindow.cancelIdleCallback?.(handle);
    }

    const timer = window.setTimeout(preloadGallery, 1400);
    return () => window.clearTimeout(timer);
  }, [preloadGallery]);

  useEffect(() => {
    if (!card || moving) return;
    const stored: StoredDrawState = {
      cardId: card.id,
      frontVisible,
      flipTurns,
      phase: phase === "settled" ? "settled" : "ready",
    };
    try {
      sessionStorage.setItem(DRAW_SESSION_KEY, JSON.stringify(stored));
    } catch {
      // 隐私模式禁用存储时仍保留当前页面内状态，不阻塞抽卡。
    }
  }, [card, flipTurns, frontVisible, moving, phase]);

  useEffect(() => {
    return () => {
      sequenceRef.current += 1;
      readyWaitRef.current?.resolve();
    };
  }, []);

  const wait = (duration: number) =>
    new Promise<void>((resolve) => window.setTimeout(resolve, duration));

  const handleCardReady = useCallback(() => {
    if (!card) return;
    setCardReady(true);
    setLoadFailed(false);
    if (readyWaitRef.current?.src === card.src) {
      readyWaitRef.current.resolve();
      readyWaitRef.current = null;
    }
  }, [card]);

  const retryCard = useCallback(() => {
    sequenceRef.current += 1;
    readyWaitRef.current?.resolve();
    readyWaitRef.current = null;
    setLoadFailed(false);
    setCardReady(false);
    setPhase(frontVisible ? "settled" : "ready");
    setRetryKey((current) => current + 1);
  }, [frontVisible]);

  const drawCard = async () => {
    if (!card || moving || !cardReady || routeLeaving) return;
    const sequence = sequenceRef.current + 1;
    sequenceRef.current = sequence;
    const flipDuration = reducedMotion || staticFallback ? 180 : 1500;

    if (phase === "ready") {
      setPhase("pressing");
      await wait(reducedMotion ? 20 : 180);
      if (sequenceRef.current !== sequence) return;
      setPhase("drawing");
      await wait(reducedMotion ? 20 : 340);
      if (sequenceRef.current !== sequence) return;
    }

    if (phase === "settled") {
      const nextIndex = randomCardIndex(cardIndex ?? undefined);
      const nextCard = cards[nextIndex];
      void preloadCardImage(nextCard.src, "high").catch(() => undefined);
      setPhase("returning");
      setFlipTurns((current) => current + 1);
      await wait(flipDuration);
      if (sequenceRef.current !== sequence) return;

      const textureReady = new Promise<void>((resolve) => {
        readyWaitRef.current = { src: nextCard.src, resolve };
      });
      setFrontVisible(false);
      setCardReady(false);
      setLoadFailed(false);
      setCardIndex(nextIndex);
      await Promise.race([textureReady, wait(800)]);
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
      <link rel="preload" as="image" href={CARD_BACK.src} />
      <Atmosphere />

      <header className="site-nav">
        <a
          className="brand-mark"
          href="/"
          aria-label="当下卡首页"
          onClick={(event) => navigateFromHome(event, "/")}
        >
          <span>当下卡</span>
          <small>PRESENCE CARDS</small>
        </a>
        <a
          className="nav-link"
          href="/gallery"
          onPointerEnter={preloadGallery}
          onFocus={preloadGallery}
          onClick={(event) => navigateFromHome(event, "/gallery")}
        >
          浏览全部
          <span aria-hidden="true">↗</span>
        </a>
      </header>

      <section className="draw-ritual" aria-labelledby="draw-title">
        <h1 className="sr-only" id="draw-title">
          抽一张当下卡
        </h1>

        <div className={`ritual-stage is-${phase}`}>
          <span className="ritual-orbit orbit-one" aria-hidden="true" />
          <span className="ritual-orbit orbit-two" aria-hidden="true" />
          <span className="ritual-orbit orbit-three" aria-hidden="true" />
          <div className="three-stage">
            {card ? (
              <Suspense fallback={null}>
                <ThreeCard
                  key={retryKey}
                  frontSrc={card.src}
                  frontAlt={card.alt}
                  frontVisible={frontVisible}
                  flipTurns={flipTurns}
                  flipping={moving || !cardReady}
                  reducedMotion={reducedMotion}
                  onFlip={drawCard}
                  onReady={handleCardReady}
                  onLoadError={() => setLoadFailed(true)}
                  onWebGLUnavailable={() => setStaticFallback(true)}
                  interactionLabel={
                    phase === "ready" ? "抽一张当下卡" : "再抽一张当下卡"
                  }
                />
              </Suspense>
            ) : null}
            <div
              className={`card-load-cover${cardReady ? " is-ready" : ""}`}
              role="status"
              aria-live="polite"
              aria-hidden={cardReady || undefined}
            >
              <div
                className="three-card-loading is-card-back"
                role="img"
                aria-label={CARD_BACK.alt}
                style={{ backgroundImage: `url(${CARD_BACK.src})` }}
              />
              <span className="card-load-sigil" aria-hidden="true">
                <i />
              </span>
              {loadFailed ? (
                <button
                  type="button"
                  className="card-load-retry"
                  onClick={retryCard}
                  disabled={moving}
                >
                  素材暂未抵达 · 重试
                </button>
              ) : (
                <small>正在唤醒此刻</small>
              )}
            </div>
            {card ? (
              <div
                className={`route-card-cover${routeLeaving ? " is-visible" : ""}`}
                aria-hidden="true"
                style={{
                  backgroundImage: `url(${frontVisible ? card.src : CARD_BACK.src})`,
                }}
              />
            ) : null}
          </div>
        </div>

        <div className={`draw-actions is-${phase}`}>
          <button
            type="button"
            className="draw-button"
            aria-label={phase === "ready" ? "抽一张当下卡" : "再抽一张当下卡"}
            onClick={drawCard}
            disabled={moving || !cardReady || routeLeaving}
          >
            <span>
              {!cardReady
                ? "准备中"
                : phase === "ready"
                  ? "抽一张"
                  : "再抽一张"}
            </span>
            <i aria-hidden="true" />
          </button>
          <p aria-live="polite">
            {!cardReady
              ? loadFailed
                ? "卡片素材加载失败，可以重试"
                : "正在预载这张当下卡"
              : moving
                ? phase === "returning"
                  ? "让卡片回到暗处"
                  : phase === "revealing"
                    ? "让这一刻显现"
                    : "让注意力慢慢聚拢"
                : phase === "settled"
                  ? "移动光标或拖动卡片 · 此刻已展开"
                  : "轻触抽卡 · 拖动卡片可以旋转"}
          </p>
        </div>
      </section>
    </main>
  );
}
