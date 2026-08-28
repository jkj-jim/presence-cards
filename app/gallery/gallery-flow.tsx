"use client";

import { Atmosphere } from "@/app/atmosphere";
import {
  preloadCardImage,
  preloadCardImages,
  preloadCardImagesWithRetry,
} from "@/app/card-image-cache";
import { MotionEntryGate, useDeviceTilt } from "@/app/device-tilt";
import { RitualLoader } from "@/app/ritual-loader";
import { cards } from "@/content/cards";
import NextImage from "next/image";
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties, MouseEvent as ReactMouseEvent } from "react";

const ThreeCard = lazy(async () => {
  const loaded = await import("../three-card");
  return { default: loaded.ThreeCard };
});

const MINIMUM_COLUMN_LENGTH = 4;
const WINDOWED_GALLERY_THRESHOLD = 60;
const GALLERY_IMAGE_LOAD_ATTEMPTS = 2;
const GALLERY_INITIAL_PRELOAD_COUNT = 15;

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

function useColumnCount() {
  const [count, setCount] = useState(5);

  useEffect(() => {
    const update = () => {
      if (window.innerWidth < 560) setCount(3);
      else if (window.innerWidth < 960) setCount(4);
      else setCount(5);
    };
    update();
    window.addEventListener("resize", update, { passive: true });
    return () => window.removeEventListener("resize", update);
  }, []);

  return count;
}

function createColumns(columnCount: number) {
  const columns = Array.from({ length: columnCount }, () => [] as number[]);

  cards.forEach((_, index) => columns[index % columnCount].push(index));

  columns.forEach((column, columnIndex) => {
    let cursor = columnIndex * 2;
    while (column.length < MINIMUM_COLUMN_LENGTH) {
      column.push(cursor % cards.length);
      cursor += columnCount + 1;
    }
  });

  return columns;
}

function GalleryTile({
  cardIndex,
  duplicate,
  priority,
  onOpen,
}: {
  cardIndex: number;
  duplicate: boolean;
  priority: boolean;
  onOpen: (index: number, trigger: HTMLButtonElement) => void;
}) {
  const card = cards[cardIndex];
  const [imageAttempt, setImageAttempt] = useState(0);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const shouldLoadEagerly =
    priority || cardIndex < GALLERY_INITIAL_PRELOAD_COUNT;

  return (
    <button
      type="button"
      className={`gallery-tile${imageLoaded ? " is-image-loaded" : ""}${
        imageFailed ? " is-load-failed" : ""
      }`}
      aria-label={`打开当下卡：${card.alt}`}
      aria-hidden={duplicate || undefined}
      tabIndex={duplicate ? -1 : 0}
      onClick={(event) => onOpen(cardIndex, event.currentTarget)}
      onPointerMove={(event) => {
        if (event.pointerType !== "mouse") return;
        const bounds = event.currentTarget.getBoundingClientRect();
        const x = (event.clientX - bounds.left) / bounds.width - 0.5;
        const y = (event.clientY - bounds.top) / bounds.height - 0.5;
        event.currentTarget.style.setProperty("--gallery-tilt-x", `${y * -7}deg`);
        event.currentTarget.style.setProperty("--gallery-tilt-y", `${x * 9}deg`);
        event.currentTarget.style.setProperty("--gallery-light-x", `${(x + 0.5) * 100}%`);
        event.currentTarget.style.setProperty("--gallery-light-y", `${(y + 0.5) * 100}%`);
      }}
      onPointerLeave={(event) => {
        event.currentTarget.style.removeProperty("--gallery-tilt-x");
        event.currentTarget.style.removeProperty("--gallery-tilt-y");
        event.currentTarget.style.removeProperty("--gallery-light-x");
        event.currentTarget.style.removeProperty("--gallery-light-y");
      }}
    >
      <NextImage
        key={imageAttempt}
        src={card.thumbnailSrc}
        alt=""
        width={480}
        height={853}
        unoptimized
        loading={shouldLoadEagerly ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
        onLoad={() => {
          setImageLoaded(true);
          setImageFailed(false);
        }}
        onError={() => {
          setImageLoaded(false);
          if (imageAttempt + 1 < GALLERY_IMAGE_LOAD_ATTEMPTS) {
            setImageAttempt((current) => current + 1);
          } else {
            setImageFailed(true);
          }
        }}
      />
      {!imageLoaded ? (
        <span
          className={`gallery-tile-placeholder${
            imageFailed ? " is-failed" : ""
          }`}
          aria-hidden="true"
        >
          {imageFailed ? "素材暂未抵达" : null}
        </span>
      ) : null}
      <span className="gallery-tile-light" aria-hidden="true" />
    </button>
  );
}

function WindowedGalleryColumn({
  column,
  columnIndex,
  reducedMotion,
  viewerOpen,
  onOpen,
}: {
  column: number[];
  columnIndex: number;
  reducedMotion: boolean;
  viewerOpen: boolean;
  onOpen: (index: number, trigger: HTMLButtonElement) => void;
}) {
  const columnRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [slotCount, setSlotCount] = useState(8);
  const [startIndex, setStartIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const pitchRef = useRef(0);
  const progressRef = useRef(0);
  const reverse = columnIndex % 2 === 1;

  useEffect(() => {
    const element = columnRef.current;
    if (!element) return;

    const update = () => {
      const bounds = element.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      const cardHeight = bounds.width * (1672 / 941);
      const gap = Math.max(11, Math.min(window.innerWidth * 0.017, 24));
      pitchRef.current = cardHeight + gap;
      setSlotCount(Math.max(7, Math.ceil(bounds.height / pitchRef.current) + 4));
    };

    const observer = new ResizeObserver(update);
    observer.observe(element);
    update();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (reducedMotion || viewerOpen || paused) return;
    let frame = 0;
    let frameScheduled = false;
    let previousTime = performance.now();
    let previousStep = Math.floor(progressRef.current);
    const secondsPerCard = 8.4 + columnIndex * 1.15;

    const move = (time: number) => {
      frameScheduled = false;
      const pitch = pitchRef.current;
      const delta = Math.min(0.05, (time - previousTime) / 1000);
      previousTime = time;
      if (pitch > 0 && document.visibilityState !== "hidden") {
        progressRef.current += delta / secondsPerCard;
        const step = Math.floor(progressRef.current);
        const remainder = (progressRef.current - step) * pitch;
        if (step !== previousStep) {
          previousStep = step;
          setStartIndex(reverse ? -step : step);
        }
        if (trackRef.current) {
          const offset = reverse ? remainder - pitch : -remainder;
          trackRef.current.style.transform = `translate3d(0, ${offset}px, 0)`;
        }
      }
      if (document.visibilityState !== "hidden") {
        frameScheduled = true;
        frame = requestAnimationFrame(move);
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === "hidden") {
        if (frameScheduled) cancelAnimationFrame(frame);
        frameScheduled = false;
        return;
      }
      if (!frameScheduled) {
        previousTime = performance.now();
        frameScheduled = true;
        frame = requestAnimationFrame(move);
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    handleVisibility();
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      if (frameScheduled) cancelAnimationFrame(frame);
    };
  }, [columnIndex, paused, reducedMotion, reverse, viewerOpen]);

  const visibleCards = useMemo(
    () =>
      Array.from({ length: slotCount }, (_, slot) => {
        const normalized =
          ((startIndex + slot) % column.length + column.length) % column.length;
        return column[normalized];
      }),
    [column, slotCount, startIndex],
  );

  useEffect(() => {
    void preloadCardImages(
      [...new Set(visibleCards.map((index) => cards[index].thumbnailSrc))],
      "auto",
    );
  }, [visibleCards]);

  return (
    <div
      ref={columnRef}
      className={`gallery-column is-windowed${reverse ? " is-reverse" : ""}`}
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
    >
      <div className="gallery-window-track" ref={trackRef}>
        {visibleCards.map((cardIndex, slot) => (
          <GalleryTile
            cardIndex={cardIndex}
            duplicate={false}
            priority={slot < 3}
            onOpen={onOpen}
            key={`${slot}-${cardIndex}`}
          />
        ))}
      </div>
    </div>
  );
}

export function GalleryFlow({
  onNavigateHome,
}: {
  onNavigateHome: () => void;
}) {
  const columnCount = useColumnCount();
  const columns = useMemo(() => createColumns(columnCount), [columnCount]);
  const reducedMotion = useReducedMotion();
  const deviceTilt = useDeviceTilt(reducedMotion);
  const [galleryReady, setGalleryReady] = useState(false);
  const [galleryLoadFailed, setGalleryLoadFailed] = useState(false);
  const [galleryRetryKey, setGalleryRetryKey] = useState(0);
  const [routeLeaving, setRouteLeaving] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [viewerReady, setViewerReady] = useState(false);
  const [viewerLoadFailed, setViewerLoadFailed] = useState(false);
  const [viewerStaticFallback, setViewerStaticFallback] = useState(false);
  const [viewerRetryKey, setViewerRetryKey] = useState(0);
  const [frontVisible, setFrontVisible] = useState(true);
  const [flipTurns, setFlipTurns] = useState(0);
  const [flipping, setFlipping] = useState(false);
  const flipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const viewerTriggerRef = useRef<HTMLButtonElement | null>(null);
  const viewerPanelRef = useRef<HTMLDivElement | null>(null);
  const viewerCloseRef = useRef<HTMLButtonElement | null>(null);
  const galleryPageRef = useRef<HTMLElement | null>(null);
  const galleryExperienceReady = galleryReady && deviceTilt.resolved;

  useEffect(() => {
    const page = galleryPageRef.current;
    if (!page || !deviceTilt.active || reducedMotion || viewerOpen) return;

    let frame = 0;
    let previousX: number | null = null;
    let previousY: number | null = null;
    const update = () => {
      const input = deviceTilt.inputRef.current;
      if (
        input.active &&
        (previousX === null ||
          previousY === null ||
          Math.abs(input.x - previousX) > 0.001 ||
          Math.abs(input.y - previousY) > 0.001)
      ) {
        previousX = input.x;
        previousY = input.y;
        page.style.setProperty(
          "--gallery-motion-tilt-x",
          `${input.y * -5.5}deg`,
        );
        page.style.setProperty(
          "--gallery-motion-tilt-y",
          `${input.x * 7}deg`,
        );
        page.style.setProperty(
          "--gallery-motion-light-x",
          `${50 + input.x * 28}%`,
        );
        page.style.setProperty(
          "--gallery-motion-light-y",
          `${50 + input.y * 24}%`,
        );
      }
      frame = window.requestAnimationFrame(update);
    };

    frame = window.requestAnimationFrame(update);
    return () => {
      window.cancelAnimationFrame(frame);
      page.style.removeProperty("--gallery-motion-tilt-x");
      page.style.removeProperty("--gallery-motion-tilt-y");
      page.style.removeProperty("--gallery-motion-light-x");
      page.style.removeProperty("--gallery-motion-light-y");
    };
  }, [deviceTilt.active, deviceTilt.inputRef, reducedMotion, viewerOpen]);

  useEffect(() => {
    let active = true;
    const firstScreenSources = [
      ...new Set(
        columns.flatMap((column) =>
          column.slice(0, 3).map((index) => cards[index].thumbnailSrc),
        ),
      ),
    ];
    void preloadCardImagesWithRetry(
      firstScreenSources,
      "high",
      GALLERY_IMAGE_LOAD_ATTEMPTS,
    ).then((failedSources) => {
      if (!active) return;
      if (failedSources.length === 0) {
        setGalleryLoadFailed(false);
        setGalleryReady(true);
      } else {
        setGalleryReady(false);
        setGalleryLoadFailed(true);
      }
    });

    return () => {
      active = false;
    };
  }, [columns, galleryRetryKey]);

  const updateCardUrl = useCallback((index: number | null) => {
    const url = new URL(window.location.href);
    if (index === null) url.searchParams.delete("card");
    else url.searchParams.set("card", cards[index].id);
    window.history.replaceState(window.history.state, "", url);
  }, []);

  const selectCard = useCallback(
    (index: number, updateUrl = true) => {
      const normalized = (index + cards.length) % cards.length;
      if (normalized !== selectedIndex) {
        setViewerReady(false);
        setViewerLoadFailed(false);
      }
      setSelectedIndex(normalized);
      setViewerOpen(true);
      setFrontVisible(true);
      setFlipTurns(0);
      setFlipping(false);
      if (updateUrl) updateCardUrl(normalized);
    },
    [selectedIndex, updateCardUrl],
  );

  const closeViewer = useCallback(() => {
    setViewerOpen(false);
    updateCardUrl(null);
    requestAnimationFrame(() => {
      viewerTriggerRef.current?.focus({ preventScroll: true });
    });
  }, [updateCardUrl]);

  useEffect(() => {
    const syncViewerFromUrl = () => {
      const cardId = new URLSearchParams(window.location.search).get("card");
      const index = cards.findIndex((card) => card.id === cardId);
      if (index >= 0) selectCard(index, false);
      else setViewerOpen(false);
    };

    syncViewerFromUrl();
    window.addEventListener("popstate", syncViewerFromUrl);
    return () => window.removeEventListener("popstate", syncViewerFromUrl);
  }, [selectCard]);

  useEffect(() => {
    if (selectedIndex === null || !viewerOpen) return;
    let active = true;

    void preloadCardImage(cards[selectedIndex].src, "high").catch(() => {
      if (active) setViewerLoadFailed(true);
    });
    // 与抽卡页一致：深度图和大图并发拉，失败只是没有视差，不算查看器加载失败。
    void preloadCardImage(cards[selectedIndex].depthSrc, "high").catch(
      () => undefined,
    );

    return () => {
      active = false;
    };
  }, [selectedIndex, viewerOpen]);

  useEffect(() => {
    if (selectedIndex === null || !viewerOpen) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeViewer();
      if (event.key === "ArrowLeft") {
        selectCard(selectedIndex - 1);
      }
      if (event.key === "ArrowRight") {
        selectCard(selectedIndex + 1);
      }
      if (event.key === "Tab") {
        const panel = viewerPanelRef.current;
        if (!panel) return;
        const controls = [
          ...panel.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
          ),
        ];
        if (controls.length === 0) return;
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.body.classList.add("has-gallery-viewer");
    requestAnimationFrame(() => viewerCloseRef.current?.focus());
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.classList.remove("has-gallery-viewer");
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [closeViewer, selectCard, selectedIndex, viewerOpen]);

  useEffect(() => {
    return () => {
      if (flipTimerRef.current) clearTimeout(flipTimerRef.current);
    };
  }, []);

  const openCard = (index: number, trigger: HTMLButtonElement) => {
    viewerTriggerRef.current = trigger;
    selectCard(index);
  };

  const flipCard = () => {
    if (flipping) return;
    const revealFront = !frontVisible;
    setFlipping(true);
    setFlipTurns((current) => current + 1);

    if (reducedMotion || viewerStaticFallback) {
      setFrontVisible(revealFront);
      setFlipping(false);
      return;
    }

    flipTimerRef.current = setTimeout(() => {
      setFrontVisible(revealFront);
      setFlipping(false);
      flipTimerRef.current = null;
    }, 1500);
  };

  const retryViewerCard = () => {
    setViewerReady(false);
    setViewerLoadFailed(false);
    setViewerRetryKey((current) => current + 1);
  };

  const retryGallery = () => {
    setGalleryReady(false);
    setGalleryLoadFailed(false);
    setGalleryRetryKey((current) => current + 1);
  };

  const navigateToHome = useCallback(
    (event: ReactMouseEvent<HTMLAnchorElement>) => {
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

      event.preventDefault();
      setRouteLeaving(true);
      onNavigateHome();
    },
    [onNavigateHome],
  );

  return (
    <main
      ref={galleryPageRef}
      className={`gallery-page${
        deviceTilt.active && !reducedMotion && !viewerOpen
          ? " has-device-tilt"
          : ""
      }`}
    >
      {cards.slice(0, GALLERY_INITIAL_PRELOAD_COUNT).map((card) => (
        <link
          rel="preload"
          as="image"
          href={card.thumbnailSrc}
          key={card.thumbnailSrc}
        />
      ))}
      <Atmosphere dense />
      <MotionEntryGate
        ready={galleryReady || galleryLoadFailed}
        motion={deviceTilt}
      />

      <header
        className="site-nav gallery-nav"
        inert={viewerOpen ? true : undefined}
      >
        <a className="brand-mark" href="/" onClick={navigateToHome}>
          <span>当下卡</span>
          <small>PRESENCE CARDS</small>
        </a>
        <div className="gallery-title">
          <span>流动画廊</span>
        </div>
        <a className="nav-link" href="/" onClick={navigateToHome}>
          返回抽卡
        </a>
      </header>

      <section
        key={galleryRetryKey}
        className={`gallery-streams${galleryReady ? " is-ready" : ""}`}
        aria-label="全部当下卡"
        aria-busy={!galleryReady}
        inert={viewerOpen ? true : undefined}
      >
        {columns.map((column, columnIndex) =>
          cards.length > WINDOWED_GALLERY_THRESHOLD ? (
            <WindowedGalleryColumn
              column={column}
              columnIndex={columnIndex}
              reducedMotion={reducedMotion}
              viewerOpen={viewerOpen}
              onOpen={openCard}
              key={`${columnCount}-${columnIndex}`}
            />
          ) : (
            <div
              className={`gallery-column${columnIndex % 2 ? " is-reverse" : ""}`}
              style={{
                "--gallery-speed": `${38 + columnIndex * 7}s`,
                "--gallery-delay": `${columnIndex * -6.7}s`,
              } as CSSProperties}
              key={`${columnCount}-${columnIndex}`}
            >
              <div className="gallery-track">
                {[false, true].map((duplicate) => (
                  <div className="gallery-segment" key={String(duplicate)}>
                    {column.map((cardIndex, itemIndex) => (
                      <GalleryTile
                        cardIndex={cardIndex}
                        duplicate={duplicate}
                        priority={!duplicate && itemIndex < 3}
                        onOpen={openCard}
                        key={`${duplicate}-${columnIndex}-${itemIndex}-${cardIndex}`}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          ),
        )}
      </section>

      <div
        className={`gallery-load-cover${
          galleryExperienceReady && !routeLeaving ? " is-ready" : ""
        }${galleryLoadFailed ? " has-error" : ""}`}
        role="status"
        aria-live="polite"
        aria-hidden={(galleryExperienceReady && !routeLeaving) || undefined}
      >
        {galleryLoadFailed ? (
          <button
            type="button"
            className="gallery-load-retry"
            onClick={retryGallery}
          >
            素材未完全抵达 · 重试
          </button>
        ) : (
          <>
            <RitualLoader variant="gallery" />
            <span className="sr-only">正在铺开画廊</span>
          </>
        )}
      </div>

      <p className="gallery-caption">让卡片流动 · 轻触展开</p>

      {selectedIndex !== null ? (
        <section
          className={`gallery-viewer${viewerOpen ? " is-open" : ""}`}
          role="dialog"
          aria-modal={viewerOpen || undefined}
          aria-hidden={!viewerOpen}
          inert={!viewerOpen ? true : undefined}
          aria-label={`当下卡：${cards[selectedIndex].alt}`}
        >
          <button
            type="button"
            className="viewer-backdrop"
            tabIndex={-1}
            aria-label="关闭卡片"
            onClick={closeViewer}
          />
          <div className="viewer-panel" ref={viewerPanelRef}>
            <div className="viewer-toolbar">
              <button type="button" onClick={closeViewer} ref={viewerCloseRef}>
                关闭
              </button>
            </div>
            <div className="viewer-card-stage">
              <Suspense fallback={null}>
                <ThreeCard
                  key={viewerRetryKey}
                  frontSrc={cards[selectedIndex].src}
                  depthSrc={cards[selectedIndex].depthSrc}
                  frontAlt={cards[selectedIndex].alt}
                  frontVisible={frontVisible}
                  flipTurns={flipTurns}
                  flipping={flipping}
                  active={viewerOpen}
                  reducedMotion={reducedMotion}
                  deviceTiltRef={deviceTilt.inputRef}
                  onFlip={flipCard}
                  onReady={() => {
                    setViewerReady(true);
                    setViewerLoadFailed(false);
                  }}
                  onLoadError={() => setViewerLoadFailed(true)}
                  onWebGLUnavailable={() => setViewerStaticFallback(true)}
                />
              </Suspense>
              <NextImage
                className={`viewer-static-card viewer-card-placeholder${
                  viewerReady ? " is-ready" : ""
                }`}
                src={cards[selectedIndex].thumbnailSrc}
                alt=""
                width={480}
                height={853}
                unoptimized
                priority
              />
              {!viewerReady ? (
                viewerLoadFailed ? (
                  <button
                    type="button"
                    className="viewer-load-status is-retry"
                    onClick={retryViewerCard}
                  >
                    素材暂未抵达 · 重试
                  </button>
                ) : (
                  <span className="viewer-load-status" role="status">
                    正在点亮卡面
                  </span>
                )
              ) : null}
            </div>
          </div>
        </section>
      ) : null}
    </main>
  );
}
