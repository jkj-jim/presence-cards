"use client";

import { Atmosphere } from "@/app/atmosphere";
import {
  preloadCardImage,
  preloadCardImages,
} from "@/app/card-image-cache";
import { RitualLoader } from "@/app/ritual-loader";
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

type DebugEntrySnapshot = Pick<
  StoredDrawState,
  "frontVisible" | "flipTurns" | "phase"
> & {
  cardIndex: number | null;
};

const DRAW_SESSION_KEY = "presence-cards:draw-state:v1";
const GALLERY_PRELOAD_COUNT = 15;
const DRAW_PREFETCH_COUNT = 3;
const DEBUG_TRIPLE_CLICK_WINDOW = 720;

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

function shuffledCardIndices(exclude?: number) {
  const shuffled = cards
    .map((_, index) => index)
    .filter((index) => index !== exclude);

  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    let swapIndex = 0;
    if (globalThis.crypto?.getRandomValues) {
      const random = new Uint32Array(1);
      globalThis.crypto.getRandomValues(random);
      swapIndex = random[0] % (index + 1);
    } else {
      swapIndex = Math.floor(Math.random() * (index + 1));
    }
    [shuffled[index], shuffled[swapIndex]] = [
      shuffled[swapIndex],
      shuffled[index],
    ];
  }

  return shuffled;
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
  const [cardFlipping, setCardFlipping] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [routeLeaving, setRouteLeaving] = useState(false);
  const [debugMode, setDebugMode] = useState(false);
  const reducedMotion = useReducedMotion();
  const sequenceRef = useRef(0);
  const readyWaitRef = useRef<{ src: string; resolve: () => void } | null>(null);
  const galleryPreloadStartedRef = useRef(false);
  const drawQueueRef = useRef<number[]>([]);
  const debugEntrySnapshotRef = useRef<DebugEntrySnapshot | null>(null);
  const debugClickSequenceRef = useRef({ count: 0, lastAt: 0 });
  const drawButtonPointerTypeRef = useRef("mouse");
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

  const preloadDrawQueue = useCallback((queue: readonly number[]) => {
    const [nextIndex, ...laterIndices] = queue.slice(0, DRAW_PREFETCH_COUNT);
    if (nextIndex === undefined) return;

    // 当前卡完成后，先确保下一张可立即揭示；再用较低优先级准备后续两张，
    // 避免未来卡片数量增加时一次性下载整套全尺寸素材。
    void preloadCardImage(cards[nextIndex].src, "high")
      .catch(() => undefined)
      .then(() =>
        preloadCardImages(
          laterIndices.map((index) => cards[index].src),
          "low",
        ),
      );
  }, []);

  useEffect(() => {
    if (!cardReady || cardIndex === null) return;
    if (drawQueueRef.current.length === 0) {
      drawQueueRef.current = shuffledCardIndices(cardIndex);
    }
    preloadDrawQueue(drawQueueRef.current);
  }, [cardIndex, cardReady, preloadDrawQueue]);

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
    if (!card || moving || cardFlipping) return;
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
  }, [card, cardFlipping, flipTurns, frontVisible, moving, phase]);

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
    setCardFlipping(false);
    setPhase(frontVisible ? "settled" : "ready");
    setRetryKey((current) => current + 1);
  }, [frontVisible]);

  const flipCard = async () => {
    if (
      !card ||
      moving ||
      cardFlipping ||
      !cardReady ||
      routeLeaving
    ) {
      return;
    }

    const sequence = sequenceRef.current + 1;
    sequenceRef.current = sequence;
    const revealFront = !frontVisible;
    const flipDuration = reducedMotion || staticFallback ? 180 : 1500;

    setCardFlipping(true);
    setFlipTurns((current) => current + 1);
    await wait(flipDuration);
    if (sequenceRef.current !== sequence) return;

    setFrontVisible(revealFront);
    if (phase === "ready" && revealFront) setPhase("settled");
    setCardFlipping(false);
  };

  const drawCard = async () => {
    if (
      !card ||
      moving ||
      cardFlipping ||
      !cardReady ||
      routeLeaving
    ) {
      return;
    }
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
      if (drawQueueRef.current.length === 0) {
        drawQueueRef.current = shuffledCardIndices(cardIndex ?? undefined);
      }
      const nextIndex = drawQueueRef.current.shift() ?? 0;
      if (drawQueueRef.current.length === 0) {
        drawQueueRef.current = shuffledCardIndices(nextIndex);
      }
      const nextCard = cards[nextIndex];
      const nextImageReady = preloadCardImage(nextCard.src, "high")
        .then(() => true)
        .catch(() => false);
      preloadDrawQueue(drawQueueRef.current);
      setPhase("returning");
      if (frontVisible) {
        setFlipTurns((current) => current + 1);
        await wait(flipDuration);
      } else {
        await wait(reducedMotion || staticFallback ? 20 : 260);
      }
      if (sequenceRef.current !== sequence) return;

      const textureReady = new Promise<void>((resolve) => {
        readyWaitRef.current = { src: nextCard.src, resolve };
      });
      setFrontVisible(false);
      setLoadFailed(false);
      setCardIndex(nextIndex);
      const textureDidLoad = await Promise.race([
        Promise.all([nextImageReady, textureReady]).then(
          ([imageDidLoad]) => imageDidLoad,
        ),
        wait(800).then(() => false),
      ]);
      if (sequenceRef.current !== sequence) return;
      // 已预取的卡片保持卡背过渡，不重新亮起 loading；只有真实等待超时才显示。
      if (!textureDidLoad) setCardReady(false);
    }

    setPhase("revealing");
    setFlipTurns((current) => current + 1);
    await wait(flipDuration);
    if (sequenceRef.current !== sequence) return;
    setFrontVisible(true);
    setPhase("settled");
  };

  const handleDrawButtonClick = (
    event: ReactMouseEvent<HTMLButtonElement>,
  ) => {
    if (event.detail === 0 || drawButtonPointerTypeRef.current !== "mouse") {
      debugClickSequenceRef.current.count = 0;
      if (!debugMode) void drawCard();
      return;
    }

    const now = performance.now();
    const clickSequence = debugClickSequenceRef.current;
    if (now - clickSequence.lastAt > DEBUG_TRIPLE_CLICK_WINDOW) {
      clickSequence.count = 0;
    }
    clickSequence.lastAt = now;
    clickSequence.count += 1;

    if (clickSequence.count >= 3) {
      clickSequence.count = 0;
      if (!debugMode) {
        const snapshot = debugEntrySnapshotRef.current;
        if (!snapshot) return;
        sequenceRef.current += 1;
        readyWaitRef.current?.resolve();
        readyWaitRef.current = null;
        setCardIndex(snapshot.cardIndex);
        setFrontVisible(snapshot.frontVisible);
        setFlipTurns(snapshot.flipTurns);
        setPhase(snapshot.phase);
        setCardFlipping(false);
      }
      debugEntrySnapshotRef.current = null;
      setDebugMode((current) => !current);
      return;
    }

    if (debugMode || clickSequence.count !== 1) return;
    if (!moving && !cardFlipping && cardReady && !routeLeaving) {
      debugEntrySnapshotRef.current = {
        cardIndex,
        frontVisible,
        flipTurns,
        phase: phase === "settled" ? "settled" : "ready",
      };
    }
    void drawCard();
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
        </a>
      </header>

      <section className="draw-ritual" aria-labelledby="draw-title">
        <h1 className="sr-only" id="draw-title">
          抽一张当下卡
        </h1>

        <div
          className={`ritual-stage is-${phase}${cardReady ? "" : " is-loading"}`}
        >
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
                  flipping={moving || cardFlipping || !cardReady}
                  reducedMotion={reducedMotion}
                  debugMode={debugMode}
                  onFlip={flipCard}
                  interactionLabel={
                    debugMode
                      ? "3D 调试卡片：拖动自由旋转，滚轮缩放，轻触翻面"
                      : undefined
                  }
                  onReady={handleCardReady}
                  onLoadError={() => {
                    setLoadFailed(true);
                    setCardReady(false);
                  }}
                  onWebGLUnavailable={() => setStaticFallback(true)}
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
              {loadFailed ? (
                <button
                  type="button"
                  className="card-load-retry"
                  onClick={retryCard}
                  disabled={moving || cardFlipping}
                >
                  素材暂未抵达 · 重试
                </button>
              ) : (
                <>
                  <RitualLoader variant="card" />
                  <span className="sr-only">正在唤醒此刻</span>
                </>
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

        <div
          className={`draw-actions is-${phase}${
            debugMode ? " is-debugging" : ""
          }${cardReady ? "" : " is-loading"}`}
        >
          <button
            type="button"
            className="draw-button"
            aria-label={
              debugMode
                ? "三击退出 3D 调试模式"
                : phase === "ready"
                  ? "抽一张当下卡"
                  : "再抽一张当下卡"
            }
            aria-disabled={
              debugMode
                ? false
                : moving || cardFlipping || !cardReady || routeLeaving
            }
            onClick={handleDrawButtonClick}
            onPointerDown={(event) => {
              drawButtonPointerTypeRef.current = event.pointerType;
            }}
            disabled={!cardReady || routeLeaving}
          >
            <span>
              {debugMode
                ? "调试模式"
                : !cardReady
                ? "准备中"
                : phase === "ready"
                  ? "抽一张"
                  : "再抽一张"}
            </span>
            <i aria-hidden="true" />
          </button>
          <p aria-live="polite">
            {debugMode
              ? "3D 调试 · 滚轮缩放 · 按住拖动自由旋转 · 三击按钮退出"
              : !cardReady
              ? loadFailed
                ? "卡片素材加载失败，可以重试"
                : "正在预载这张当下卡"
              : cardFlipping
                ? "轻触翻面 · 仍是同一张卡"
                : moving
                ? phase === "returning"
                  ? "让卡片回到暗处"
                  : phase === "revealing"
                    ? "让这一刻显现"
                    : "让注意力慢慢聚拢"
                : phase === "settled"
                  ? "轻触卡片翻面 · 移动光标或拖动卡片"
                  : "点击下方按钮抽卡 · 卡片也可以直接翻面"}
          </p>
        </div>
      </section>
    </main>
  );
}
