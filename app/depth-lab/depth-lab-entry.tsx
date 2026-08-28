"use client";

import { RitualLoader } from "@/app/ritual-loader";
import { CARD_BACK, cards, type PresenceCardId } from "@/content/cards";
import { useCallback, useEffect, useRef, useState } from "react";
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

type MotionStatus =
  | "probing"
  | "needs-gesture"
  | "requesting"
  | "active"
  | "denied"
  | "unavailable"
  | "reduced-motion";

type MotionPermission = "granted" | "denied";
type OrientationEventConstructor = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<MotionPermission>;
};

const MOTION_DEAD_ZONE = 0.7;
const MOTION_RANGE_X = 14;
const MOTION_RANGE_Y = 12;
const MOTION_PROBE_TIMEOUT = 1800;

const MOTION_STATUS_LABELS: Record<MotionStatus, string> = {
  probing: "正在连接体感",
  "needs-gesture": "等待体感授权",
  requesting: "正在请求体感权限",
  active: "体感已连接 · 也可直接拖动",
  denied: "体感未开启 · 仍可直接拖动",
  unavailable: "未检测到体感 · 仍可直接拖动",
  "reduced-motion": "已遵循减少动态效果 · 可直接拖动",
};

function screenOrientationAngle() {
  const legacyOrientation = (window as Window & { orientation?: number })
    .orientation;
  const rawAngle = window.screen.orientation?.angle ?? legacyOrientation ?? 0;
  return ((rawAngle % 360) + 360) % 360;
}

function shortestAngleDelta(value: number, origin: number) {
  return ((value - origin + 540) % 360) - 180;
}

function normalizeMotionDelta(delta: number, range: number) {
  const magnitude = Math.max(0, Math.abs(delta) - MOTION_DEAD_ZONE);
  return Math.max(-1, Math.min(1, Math.sign(delta) * (magnitude / range)));
}

function motionPointer(
  betaDelta: number,
  gammaDelta: number,
  angle: number,
): SharedPointer {
  let horizontal = gammaDelta;
  let vertical = betaDelta;

  if (angle === 90) {
    horizontal = betaDelta;
    vertical = -gammaDelta;
  } else if (angle === 180) {
    horizontal = -gammaDelta;
    vertical = -betaDelta;
  } else if (angle === 270) {
    horizontal = -betaDelta;
    vertical = gammaDelta;
  }

  return {
    x: normalizeMotionDelta(horizontal, MOTION_RANGE_X),
    // 实验页的 y 向上为正；反转设备纵轴后，手机上沿抬起时卡片上沿也同向抬起。
    y: normalizeMotionDelta(-vertical, MOTION_RANGE_Y),
    active: true,
    source: "motion",
  };
}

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

type VariantId = (typeof variants)[number]["id"];

export function DepthLabEntry() {
  const [selectedId, setSelectedId] = useState<PilotCardId>("senses");
  const [intensity, setIntensity] = useState(68);
  const [motionStatus, setMotionStatus] = useState<MotionStatus>("probing");
  const [settledVariants, setSettledVariants] = useState<ReadonlySet<VariantId>>(
    () => new Set(),
  );
  const pointerRef = useRef<SharedPointer>({
    x: 0,
    y: 0,
    active: false,
    source: "idle",
  });
  const motionBaselineRef = useRef<{ beta: number; gamma: number } | null>(null);
  const motionStartedRef = useRef(false);
  const motionProbeTimeoutRef = useRef<number | null>(null);
  const selectedCard =
    pilotCards.find((card) => card.id === selectedId) ?? pilotCards[0];
  const labReady = settledVariants.size === variants.length;
  const motionResolved =
    motionStatus === "active" ||
    motionStatus === "denied" ||
    motionStatus === "unavailable" ||
    motionStatus === "reduced-motion";
  const needsMotionGesture =
    motionStatus === "needs-gesture" ||
    motionStatus === "requesting";
  const gateVisible = !labReady || !motionResolved;
  const gateLoading =
    !labReady || motionStatus === "probing" || motionStatus === "requesting";

  const markVariantSettled = useCallback((variantId: VariantId) => {
    setSettledVariants((current) => {
      if (current.has(variantId)) return current;
      const next = new Set(current);
      next.add(variantId);
      return next;
    });
  }, []);

  const startMotionProbeTimeout = useCallback(() => {
    if (motionProbeTimeoutRef.current !== null) {
      window.clearTimeout(motionProbeTimeoutRef.current);
    }
    motionProbeTimeoutRef.current = window.setTimeout(() => {
      if (!motionStartedRef.current) setMotionStatus("unavailable");
    }, MOTION_PROBE_TIMEOUT);
  }, []);

  const requestMotionAccess = useCallback(async () => {
    if (!window.isSecureContext || !("DeviceOrientationEvent" in window)) {
      setMotionStatus("unavailable");
      return;
    }

    const orientationEvent = DeviceOrientationEvent as OrientationEventConstructor;
    const requestPermission = orientationEvent.requestPermission;
    if (typeof requestPermission !== "function") {
      setMotionStatus("probing");
      startMotionProbeTimeout();
      return;
    }

    setMotionStatus("requesting");
    try {
      // Safari 要求调用本身仍处于这次真实点击的 user activation 中，因此这里不能
      // 在 requestPermission 之前插入任何 await，也不能用程序化 click 代替。
      const permission = await requestPermission.call(orientationEvent);
      if (permission === "granted") {
        motionBaselineRef.current = null;
        if (motionStartedRef.current) {
          setMotionStatus("active");
        } else {
          setMotionStatus("probing");
          startMotionProbeTimeout();
        }
      } else {
        setMotionStatus("denied");
      }
    } catch {
      setMotionStatus("denied");
    }
  }, [startMotionProbeTimeout]);

  useEffect(() => {
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (reducedMotion) {
      const statusFrame = window.requestAnimationFrame(() => {
        setMotionStatus("reduced-motion");
      });
      return () => window.cancelAnimationFrame(statusFrame);
    }
    if (!window.isSecureContext || !("DeviceOrientationEvent" in window)) {
      const statusFrame = window.requestAnimationFrame(() => {
        setMotionStatus("unavailable");
      });
      return () => window.cancelAnimationFrame(statusFrame);
    }

    const orientationEvent = DeviceOrientationEvent as OrientationEventConstructor;
    const requestPermission = orientationEvent.requestPermission;

    const handleOrientation = (event: DeviceOrientationEvent) => {
      if (event.beta === null || event.gamma === null) return;

      if (!motionBaselineRef.current) {
        motionBaselineRef.current = { beta: event.beta, gamma: event.gamma };
      }
      if (pointerRef.current.source === "pointer") return;

      const baseline = motionBaselineRef.current;
      pointerRef.current = motionPointer(
        shortestAngleDelta(event.beta, baseline.beta),
        event.gamma - baseline.gamma,
        screenOrientationAngle(),
      );
      if (!motionStartedRef.current) {
        motionStartedRef.current = true;
        if (motionProbeTimeoutRef.current !== null) {
          window.clearTimeout(motionProbeTimeoutRef.current);
          motionProbeTimeoutRef.current = null;
        }
        setMotionStatus("active");
      }
    };

    const recalibrate = () => {
      motionBaselineRef.current = null;
      if (pointerRef.current.source === "motion") {
        pointerRef.current = {
          x: 0,
          y: 0,
          active: true,
          source: "motion",
        };
      }
    };

    window.addEventListener("deviceorientation", handleOrientation, {
      passive: true,
    });
    window.addEventListener("orientationchange", recalibrate, { passive: true });
    window.screen.orientation?.addEventListener("change", recalibrate);

    let cancelled = false;
    if (typeof requestPermission === "function") {
      // 已授权或已拒绝的来源可以在没有手势时直接返回现有状态；只有仍为 prompt
      // 才会因缺少 user activation 拒绝，此时再显示「轻触进入」。
      void requestPermission
        .call(orientationEvent)
        .then((permission) => {
          if (cancelled || motionStartedRef.current) return;
          if (permission === "granted") {
            setMotionStatus("probing");
            startMotionProbeTimeout();
          } else {
            setMotionStatus("denied");
          }
        })
        .catch(() => {
          if (!cancelled && !motionStartedRef.current) {
            setMotionStatus("needs-gesture");
          }
        });
    } else {
      startMotionProbeTimeout();
    }

    return () => {
      cancelled = true;
      window.removeEventListener("deviceorientation", handleOrientation);
      window.removeEventListener("orientationchange", recalibrate);
      window.screen.orientation?.removeEventListener("change", recalibrate);
      if (motionProbeTimeoutRef.current !== null) {
        window.clearTimeout(motionProbeTimeoutRef.current);
        motionProbeTimeoutRef.current = null;
      }
      if (pointerRef.current.source === "motion") {
        pointerRef.current = { x: 0, y: 0, active: false, source: "idle" };
      }
    };
  }, [startMotionProbeTimeout]);

  const gateCard = (
    <span className={styles.motionGateMark} aria-hidden="true">
      <span className="card-load-cover">
        <span
          className="three-card-loading is-card-back"
          style={{ backgroundImage: `url(${CARD_BACK.src})` }}
        />
        {gateLoading ? <RitualLoader variant="card" /> : null}
      </span>
    </span>
  );

  return (
    <main
      className={`${styles.page}${
        gateVisible ? ` ${styles.motionGated}` : ""
      }`}
    >
      {gateVisible ? (
        <div className={styles.motionGate} role="dialog" aria-modal="true">
          {needsMotionGesture ? (
            <button
              type="button"
              className={styles.motionGateButton}
              onClick={requestMotionAccess}
              disabled={motionStatus === "requesting"}
            >
              {gateCard}
              {motionStatus === "needs-gesture" ? (
                <strong>轻触进入</strong>
              ) : null}
            </button>
          ) : (
            <div className={styles.motionGateLoading} role="status">
              {gateCard}
              <span className="sr-only">正在唤醒此刻</span>
            </div>
          )}
        </div>
      ) : null}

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

            <div
              className={`${styles.motionStatus} ${
                motionStatus === "active" ? styles.motionActive : ""
              }`}
              role="status"
              aria-live="polite"
              data-motion-status={motionStatus}
            >
              <i aria-hidden="true" />
              {MOTION_STATUS_LABELS[motionStatus]}
            </div>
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
              onSettled={() => markVariantSettled(variant.id)}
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
