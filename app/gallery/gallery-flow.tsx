"use client";

import { Atmosphere } from "@/app/atmosphere";
import { cards } from "@/content/cards";
import NextImage from "next/image";
import Link from "next/link";
import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CSSProperties } from "react";

const ThreeCard = lazy(async () => {
  const loaded = await import("../three-card");
  return { default: loaded.ThreeCard };
});

const MINIMUM_COLUMN_LENGTH = 4;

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
  onOpen: (index: number) => void;
}) {
  const card = cards[cardIndex];

  return (
    <button
      type="button"
      className="gallery-tile"
      aria-label={`打开当下卡：${card.alt}`}
      aria-hidden={duplicate || undefined}
      tabIndex={duplicate ? -1 : 0}
      onClick={() => onOpen(cardIndex)}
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
        src={card.thumbnailSrc}
        alt=""
        width={480}
        height={853}
        unoptimized
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
      />
      <span className="gallery-tile-light" aria-hidden="true" />
    </button>
  );
}

export function GalleryFlow() {
  const columnCount = useColumnCount();
  const columns = useMemo(() => createColumns(columnCount), [columnCount]);
  const reducedMotion = useReducedMotion();
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [frontVisible, setFrontVisible] = useState(true);
  const [flipTurns, setFlipTurns] = useState(0);
  const [flipping, setFlipping] = useState(false);
  const flipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    cards.slice(0, Math.min(cards.length, columnCount * 3)).forEach((card) => {
      const image = new Image();
      image.src = card.thumbnailSrc;
    });
  }, [columnCount]);

  useEffect(() => {
    if (selectedIndex === null) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedIndex(null);
      if (event.key === "ArrowLeft") {
        setSelectedIndex((current) =>
          current === null ? null : (current - 1 + cards.length) % cards.length,
        );
      }
      if (event.key === "ArrowRight") {
        setSelectedIndex((current) =>
          current === null ? null : (current + 1) % cards.length,
        );
      }
    };

    document.body.classList.add("has-gallery-viewer");
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.classList.remove("has-gallery-viewer");
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [selectedIndex]);

  useEffect(() => {
    return () => {
      if (flipTimerRef.current) clearTimeout(flipTimerRef.current);
    };
  }, []);

  const openCard = (index: number) => {
    setSelectedIndex(index);
    setFrontVisible(true);
    setFlipTurns(0);
    setFlipping(false);
  };

  const flipCard = () => {
    if (flipping) return;
    const revealFront = !frontVisible;
    setFlipping(true);
    setFlipTurns((current) => current + 1);

    if (reducedMotion) {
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

  return (
    <main className="gallery-page">
      <Atmosphere dense />

      <header className="site-nav gallery-nav">
        <Link className="brand-mark" href="/">
          <span>当下卡</span>
          <small>PRESENCE CARDS</small>
        </Link>
        <div className="gallery-title">
          <span>流动画廊</span>
          <small>{String(cards.length).padStart(2, "0")} 张当下卡</small>
        </div>
        <Link className="nav-link" href="/">
          返回抽卡
        </Link>
      </header>

      <section className="gallery-streams" aria-label="全部当下卡">
        {columns.map((column, columnIndex) => (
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
        ))}
      </section>

      <p className="gallery-caption">让卡片流动 · 轻触展开</p>

      {selectedIndex !== null ? (
        <section
          className="gallery-viewer"
          role="dialog"
          aria-modal="true"
          aria-label={`当下卡：${cards[selectedIndex].alt}`}
        >
          <button
            type="button"
            className="viewer-backdrop"
            aria-label="关闭卡片"
            onClick={() => setSelectedIndex(null)}
          />
          <div className="viewer-panel">
            <div className="viewer-toolbar">
              <span>{String(selectedIndex + 1).padStart(2, "0")}</span>
              <button type="button" onClick={() => setSelectedIndex(null)}>
                关闭
              </button>
            </div>
            <div className="viewer-card-stage">
              <Suspense
                fallback={
                  <NextImage
                    className="viewer-static-card"
                    src={cards[selectedIndex].src}
                    alt={cards[selectedIndex].alt}
                    width={941}
                    height={1672}
                    unoptimized
                  />
                }
              >
                <ThreeCard
                  frontSrc={cards[selectedIndex].src}
                  frontAlt={cards[selectedIndex].alt}
                  frontVisible={frontVisible}
                  flipTurns={flipTurns}
                  flipping={flipping}
                  reducedMotion={reducedMotion}
                  onFlip={flipCard}
                />
              </Suspense>
            </div>
            <div className="viewer-pagination">
              <button
                type="button"
                onClick={() =>
                  setSelectedIndex(
                    (selectedIndex - 1 + cards.length) % cards.length,
                  )
                }
              >
                上一张
              </button>
              <button
                type="button"
                onClick={() => setSelectedIndex((selectedIndex + 1) % cards.length)}
              >
                下一张
              </button>
            </div>
          </div>
        </section>
      ) : null}
    </main>
  );
}
