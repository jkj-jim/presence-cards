"use client";

import { RitualLoader } from "@/app/ritual-loader";
import { CARD_BACK } from "@/content/cards";
import { useCallback, useEffect, useRef, useState } from "react";

export type DeviceTiltInput = {
  x: number;
  y: number;
  active: boolean;
};

type MotionAccessStatus =
  | "checking"
  | "needs-gesture"
  | "requesting"
  | "granted"
  | "denied"
  | "direct"
  | "unavailable"
  | "reduced-motion";

type MotionPermission = "granted" | "denied";
type OrientationEventConstructor = typeof DeviceOrientationEvent & {
  requestPermission?: () => Promise<MotionPermission>;
};

const MOTION_DEAD_ZONE = 0.7;
const MOTION_RANGE_X = 14;
const MOTION_RANGE_Y = 12;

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

function deviceTiltInput(
  betaDelta: number,
  gammaDelta: number,
  angle: number,
): DeviceTiltInput {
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
    // ThreeCard 的 y 使用屏幕纵轴约定。这里保持设备纵轴同向，最终与
    // /depth-lab 已确认的「手机上沿抬起，卡片上沿同向抬起」一致。
    y: normalizeMotionDelta(vertical, MOTION_RANGE_Y),
    active: true,
  };
}

export function useDeviceTilt(reducedMotion: boolean) {
  const [status, setStatus] = useState<MotionAccessStatus>("checking");
  const [active, setActive] = useState(false);
  const inputRef = useRef<DeviceTiltInput>({ x: 0, y: 0, active: false });
  const baselineRef = useRef<{ beta: number; gamma: number } | null>(null);
  const startedRef = useRef(false);

  const requestAccess = useCallback(async () => {
    if (!window.isSecureContext || !("DeviceOrientationEvent" in window)) {
      setStatus("unavailable");
      return;
    }

    const orientationEvent =
      DeviceOrientationEvent as OrientationEventConstructor;
    const requestPermission = orientationEvent.requestPermission;
    if (typeof requestPermission !== "function") {
      setStatus("direct");
      return;
    }

    setStatus("requesting");
    try {
      // iOS 必须在这次真实点击的 user activation 里直接调用。
      const permission = await requestPermission.call(orientationEvent);
      if (permission === "granted") {
        baselineRef.current = null;
        setStatus("granted");
      } else {
        setStatus("denied");
      }
    } catch {
      setStatus("denied");
    }
  }, []);

  useEffect(() => {
    if (reducedMotion) {
      inputRef.current = { x: 0, y: 0, active: false };
      startedRef.current = false;
      const frame = window.requestAnimationFrame(() => {
        setActive(false);
        setStatus("reduced-motion");
      });
      return () => window.cancelAnimationFrame(frame);
    }

    if (!window.isSecureContext || !("DeviceOrientationEvent" in window)) {
      const frame = window.requestAnimationFrame(() => {
        setStatus("unavailable");
      });
      return () => window.cancelAnimationFrame(frame);
    }

    const orientationEvent =
      DeviceOrientationEvent as OrientationEventConstructor;
    const requestPermission = orientationEvent.requestPermission;

    const handleOrientation = (event: DeviceOrientationEvent) => {
      if (event.beta === null || event.gamma === null) return;
      if (!baselineRef.current) {
        baselineRef.current = { beta: event.beta, gamma: event.gamma };
      }

      const baseline = baselineRef.current;
      inputRef.current = deviceTiltInput(
        shortestAngleDelta(event.beta, baseline.beta),
        event.gamma - baseline.gamma,
        screenOrientationAngle(),
      );

      if (!startedRef.current) {
        startedRef.current = true;
        setActive(true);
      }
    };

    const recalibrate = () => {
      baselineRef.current = null;
      inputRef.current = { x: 0, y: 0, active: startedRef.current };
    };

    window.addEventListener("deviceorientation", handleOrientation, {
      passive: true,
    });
    window.addEventListener("orientationchange", recalibrate, { passive: true });
    window.screen.orientation?.addEventListener("change", recalibrate);

    let cancelled = false;
    if (typeof requestPermission === "function") {
      // 无手势调用只用来读取 Safari 已经记住的结果：已授权直接进，
      // 已拒绝直接降级，只有仍为 prompt 才会因缺少手势拒绝 Promise。
      void requestPermission
        .call(orientationEvent)
        .then((permission) => {
          if (cancelled) return;
          setStatus(permission === "granted" ? "granted" : "denied");
        })
        .catch(() => {
          if (!cancelled) setStatus("needs-gesture");
        });
    } else {
      const frame = window.requestAnimationFrame(() => setStatus("direct"));
      return () => {
        cancelled = true;
        window.cancelAnimationFrame(frame);
        window.removeEventListener("deviceorientation", handleOrientation);
        window.removeEventListener("orientationchange", recalibrate);
        window.screen.orientation?.removeEventListener("change", recalibrate);
        inputRef.current = { x: 0, y: 0, active: false };
        startedRef.current = false;
      };
    }

    return () => {
      cancelled = true;
      window.removeEventListener("deviceorientation", handleOrientation);
      window.removeEventListener("orientationchange", recalibrate);
      window.screen.orientation?.removeEventListener("change", recalibrate);
      inputRef.current = { x: 0, y: 0, active: false };
      startedRef.current = false;
    };
  }, [reducedMotion]);

  const resolved =
    status === "granted" ||
    status === "denied" ||
    status === "direct" ||
    status === "unavailable" ||
    status === "reduced-motion";

  return {
    active,
    inputRef,
    needsGesture: status === "needs-gesture",
    requestAccess,
    resolved,
    status,
  };
}

type DeviceTiltController = ReturnType<typeof useDeviceTilt>;

export function MotionEntryGate({
  ready,
  motion,
}: {
  ready: boolean;
  motion: DeviceTiltController;
}) {
  if (ready && motion.resolved) return null;

  const loading =
    !ready || motion.status === "checking" || motion.status === "requesting";
  const gateCard = (
    <span className="motion-entry-card" aria-hidden="true">
      <span className="card-load-cover">
        <span
          className="three-card-loading is-card-back"
          style={{ backgroundImage: `url(${CARD_BACK.src})` }}
        />
        {loading ? <RitualLoader variant="card" /> : null}
      </span>
    </span>
  );

  return (
    <div className="motion-entry-gate" role="dialog" aria-modal="true">
      {motion.needsGesture ? (
        <button
          type="button"
          className="motion-entry-button"
          onClick={motion.requestAccess}
        >
          {gateCard}
          <strong>轻触进入</strong>
        </button>
      ) : (
        <div className="motion-entry-loading" role="status">
          {gateCard}
          <span className="sr-only">正在唤醒此刻</span>
        </div>
      )}
    </div>
  );
}
