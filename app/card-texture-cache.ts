"use client";

import { preloadCardImage } from "@/app/card-image-cache";
import {
  LinearFilter,
  SRGBColorSpace,
  Texture,
  type WebGLRenderer,
} from "three";

const textureCache = new Map<string, Promise<Texture>>();

function createTexture(src: string) {
  const cached = textureCache.get(src);
  if (cached) return cached;

  const request = preloadCardImage(src, "high")
    .then((image) => {
      const texture = new Texture(image);
      texture.colorSpace = SRGBColorSpace;
      texture.generateMipmaps = false;
      texture.minFilter = LinearFilter;
      texture.magFilter = LinearFilter;
      texture.needsUpdate = true;
      return texture;
    })
    .catch((error) => {
      textureCache.delete(src);
      throw error;
    });

  textureCache.set(src, request);
  return request;
}

export async function getCardTexture(src: string, renderer: WebGLRenderer) {
  const texture = await createTexture(src);
  const anisotropy = Math.min(
    16,
    renderer.capabilities.getMaxAnisotropy(),
  );

  if (texture.anisotropy !== anisotropy) {
    texture.anisotropy = anisotropy;
    texture.needsUpdate = true;
  }

  return texture;
}
