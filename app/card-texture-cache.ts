"use client";

import { preloadCardImage } from "@/app/card-image-cache";
import {
  LinearFilter,
  SRGBColorSpace,
  Texture,
  type WebGLRenderer,
} from "three";

type TextureEntry = {
  promise: Promise<Texture>;
  texture: Texture | null;
  references: number;
  lastUsed: number;
};

// 当前正反面之外只保留少量近期 GPU 纹理。图片字节和有限的解码结果由下一级缓存
// 管理，因此大量卡片被浏览后也不会让显存无限增长。
const MAX_UNUSED_TEXTURES = 4;
const textureCache = new Map<string, TextureEntry>();

function pruneTextures() {
  const unused = [...textureCache.entries()]
    .filter(([, entry]) => entry.references === 0 && entry.texture)
    .sort((left, right) => right[1].lastUsed - left[1].lastUsed);

  unused.slice(MAX_UNUSED_TEXTURES).forEach(([src, entry]) => {
    entry.texture?.dispose();
    textureCache.delete(src);
  });
}

function createEntry(src: string) {
  const entry: TextureEntry = {
    promise: Promise.resolve(null as unknown as Texture),
    texture: null,
    references: 0,
    lastUsed: performance.now(),
  };

  entry.promise = preloadCardImage(src, "high")
    .then((image) => {
      const texture = new Texture(image);
      texture.colorSpace = SRGBColorSpace;
      texture.generateMipmaps = false;
      texture.minFilter = LinearFilter;
      texture.magFilter = LinearFilter;
      texture.needsUpdate = true;
      entry.texture = texture;
      pruneTextures();
      return texture;
    })
    .catch((error) => {
      textureCache.delete(src);
      throw error;
    });

  textureCache.set(src, entry);
  return entry;
}

export async function acquireCardTexture(src: string, renderer: WebGLRenderer) {
  const entry = textureCache.get(src) ?? createEntry(src);
  entry.references += 1;
  entry.lastUsed = performance.now();

  try {
    const texture = await entry.promise;
    const anisotropy = Math.min(
      16,
      renderer.capabilities.getMaxAnisotropy(),
    );

    if (texture.anisotropy !== anisotropy) {
      texture.anisotropy = anisotropy;
      texture.needsUpdate = true;
    }

    return texture;
  } catch (error) {
    entry.references = Math.max(0, entry.references - 1);
    throw error;
  }
}

export function releaseCardTexture(src: string) {
  const entry = textureCache.get(src);
  if (!entry) return;
  entry.references = Math.max(0, entry.references - 1);
  entry.lastUsed = performance.now();
  pruneTextures();
}
