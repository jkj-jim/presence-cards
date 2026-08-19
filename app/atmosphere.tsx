"use client";

import { useEffect, useRef } from "react";

function createRandom(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function drawAtmosphere(
  canvas: HTMLCanvasElement,
  context: CanvasRenderingContext2D,
) {
  const width = Math.max(window.innerWidth, 320);
  const height = Math.max(window.innerHeight, 560);
  const pixelRatio = Math.min(window.devicePixelRatio, 1.5);
  const random = createRandom(width * 97 + height * 131);

  canvas.width = Math.round(width * pixelRatio);
  canvas.height = Math.round(height * pixelRatio);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
  context.clearRect(0, 0, width, height);

  const grain = Math.round((width * height) / 560);
  for (let index = 0; index < grain; index += 1) {
    const warm = random() > 0.84;
    const alpha = 0.018 + random() * 0.036;
    context.fillStyle = warm
      ? `rgba(212, 176, 102, ${alpha})`
      : `rgba(206, 223, 219, ${alpha})`;
    context.fillRect(random() * width, random() * height, 0.45 + random(), 0.45 + random());
  }

  context.save();
  context.translate(width * 0.51, height * 0.5);
  context.rotate(-0.14);
  for (let ring = 0; ring < 7; ring += 1) {
    context.beginPath();
    context.ellipse(
      0,
      0,
      width * (0.16 + ring * 0.068),
      height * (0.09 + ring * 0.046),
      ring * 0.014,
      Math.PI * (0.08 + ring * 0.025),
      Math.PI * (1.32 + ring * 0.045),
    );
    context.strokeStyle = `rgba(213, 181, 112, ${0.034 - ring * 0.0025})`;
    context.lineWidth = 0.7;
    context.stroke();
  }
  context.restore();

  const stars = Math.round(Math.min(180, Math.max(80, width / 8)));
  for (let index = 0; index < stars; index += 1) {
    const x = random() * width;
    const y = random() * height;
    const radius = random() > 0.92 ? 1.05 : 0.42 + random() * 0.42;
    const opacity = 0.09 + random() * 0.3;
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fillStyle = `rgba(235, 211, 158, ${opacity})`;
    context.fill();
  }

  for (let path = 0; path < 5; path += 1) {
    const startX = random() * width * 0.3 - width * 0.06;
    const startY = random() * height;
    context.beginPath();
    context.moveTo(startX, startY);
    context.bezierCurveTo(
      width * (0.2 + random() * 0.2),
      height * random(),
      width * (0.64 + random() * 0.2),
      height * random(),
      width * (0.92 + random() * 0.12),
      height * random(),
    );
    context.strokeStyle = `rgba(162, 192, 189, ${0.018 + random() * 0.024})`;
    context.lineWidth = 0.6 + random() * 0.6;
    context.stroke();
  }
}

export function Atmosphere({ dense = false }: { dense?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;

    let resizeFrame = 0;
    const draw = () => drawAtmosphere(canvas, context);
    const handleResize = () => {
      cancelAnimationFrame(resizeFrame);
      resizeFrame = requestAnimationFrame(draw);
    };

    draw();
    window.addEventListener("resize", handleResize, { passive: true });

    return () => {
      cancelAnimationFrame(resizeFrame);
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  return (
    <div className={`atmosphere${dense ? " is-dense" : ""}`} aria-hidden="true">
      <canvas ref={canvasRef} />
      <span className="atmosphere-fog atmosphere-fog-one" />
      <span className="atmosphere-fog atmosphere-fog-two" />
      <span className="atmosphere-vignette" />
    </div>
  );
}

