"use client";

import {
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  type WebGLRenderer,
} from "three";

const RELIEF_WIDTH = 512;
const RELIEF_HEIGHT = Math.round((RELIEF_WIDTH * 1672) / 941);

const RINGS = [
  { radius: 118, width: 2.05, depth: 0.062 },
  { radius: 139, width: 2.35, depth: 0.078 },
  { radius: 161, width: 2.2, depth: 0.068 },
  { radius: 184, width: 2.55, depth: 0.086 },
] as const;

function clamp(value: number, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

function smoothstep(edge0: number, edge1: number, value: number) {
  const amount = clamp((value - edge0) / (edge1 - edge0));
  return amount * amount * (3 - 2 * amount);
}

function hashNoise(x: number, y: number) {
  const value = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
  return value - Math.floor(value);
}

/**
 * Packs the card-back material controls into one texture:
 * R = shallow height, G = roughness, B = metallic gold mask.
 * The map follows the published 941:1672 UVs, so the pressed rings and raised
 * central seam stay registered with the existing artwork at every card size.
 */
export function createCardBackReliefTexture(renderer: WebGLRenderer) {
  const canvas = document.createElement("canvas");
  canvas.width = RELIEF_WIDTH;
  canvas.height = RELIEF_HEIGHT;

  const context = canvas.getContext("2d");
  if (!context) return null;

  const image = context.createImageData(RELIEF_WIDTH, RELIEF_HEIGHT);
  const centerX = (RELIEF_WIDTH - 1) / 2;
  const centerY = (RELIEF_HEIGHT - 1) / 2;

  for (let y = 0; y < RELIEF_HEIGHT; y += 1) {
    for (let x = 0; x < RELIEF_WIDTH; x += 1) {
      const deltaX = x - centerX;
      const deltaY = y - centerY;
      const radius = Math.hypot(deltaX, deltaY);
      let recessedRings = 0;

      for (const ring of RINGS) {
        const distance = Math.abs(radius - ring.radius);
        const profile = Math.exp(-0.5 * (distance / ring.width) ** 2);
        recessedRings += profile * ring.depth;
      }

      // The original seam runs through most of the card, but only its narrow
      // core is raised. The baked glow remains color, rather than becoming a
      // broad mound in the relief.
      const seamEnvelope =
        1 - smoothstep(RELIEF_HEIGHT * 0.4, RELIEF_HEIGHT * 0.5, Math.abs(deltaY));
      const seam =
        Math.exp(-0.5 * (deltaX / 1.45) ** 2) * seamEnvelope;
      const diamondDistance =
        Math.abs(deltaX) / 9.5 + Math.abs(deltaY) / 78;
      const diamond = 1 - smoothstep(0.68, 1, diamondDistance);
      const goldMask = clamp(Math.max(seam * 0.72, diamond));

      // A tiny, mipmapped fibre variation keeps the dark paper from reading as
      // plastic without producing visible glitter at oblique viewing angles.
      const fibre = (hashNoise(x, y) - 0.5) * 0.012;
      const height = clamp(
        0.5 + seam * 0.13 + diamond * 0.24 - recessedRings + fibre,
      );
      const ringMask = clamp(recessedRings * 12);
      const roughness = clamp(0.94 - goldMask * 0.42 - ringMask * 0.18);
      const metalness = clamp(Math.max(goldMask * 0.82, ringMask * 0.14));
      const offset = (y * RELIEF_WIDTH + x) * 4;

      image.data[offset] = Math.round(height * 255);
      image.data[offset + 1] = Math.round(roughness * 255);
      image.data[offset + 2] = Math.round(metalness * 255);
      image.data[offset + 3] = 255;
    }
  }

  context.putImageData(image, 0, 0);

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = NoColorSpace;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = Math.min(
    16,
    renderer.capabilities.getMaxAnisotropy(),
  );
  texture.needsUpdate = true;
  return texture;
}
