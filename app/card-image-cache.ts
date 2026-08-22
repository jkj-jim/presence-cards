"use client";

type ImagePriority = "high" | "low" | "auto";

type DecodedImageEntry = {
  promise: Promise<HTMLImageElement>;
  settled: boolean;
  pixels: number;
};

// 保留当前视口和最近访问所需的解码结果；更早的条目只从内存移除，浏览器 HTTP
// 缓存仍会复用已下载字节，避免未来数百张卡片长期占据大量解码内存。
const MAX_DECODED_IMAGES = 48;
const MAX_DECODED_PIXELS = 12_000_000;
const decodedImageCache = new Map<string, DecodedImageEntry>();

function touchEntry(src: string, entry: DecodedImageEntry) {
  decodedImageCache.delete(src);
  decodedImageCache.set(src, entry);
}

function trimDecodedImages() {
  let cachedPixels = [...decodedImageCache.values()].reduce(
    (total, entry) => total + entry.pixels,
    0,
  );
  if (
    decodedImageCache.size <= MAX_DECODED_IMAGES &&
    cachedPixels <= MAX_DECODED_PIXELS
  ) {
    return;
  }

  for (const [src, entry] of decodedImageCache) {
    if (!entry.settled) continue;
    decodedImageCache.delete(src);
    cachedPixels -= entry.pixels;
    if (
      decodedImageCache.size <= MAX_DECODED_IMAGES &&
      cachedPixels <= MAX_DECODED_PIXELS
    ) {
      break;
    }
  }
}

export function preloadCardImage(
  src: string,
  priority: ImagePriority = "auto",
) {
  const cached = decodedImageCache.get(src);
  if (cached) {
    touchEntry(src, cached);
    return cached.promise;
  }

  const entry: DecodedImageEntry = {
    settled: false,
    pixels: 0,
    promise: Promise.resolve(null as unknown as HTMLImageElement),
  };

  const request = new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    let finishing = false;

    image.decoding = "async";
    image.loading = "eager";
    image.fetchPriority = priority;

    const cleanup = () => {
      image.removeEventListener("load", finish);
      image.removeEventListener("error", fail);
    };

    const finish = () => {
      if (finishing) return;
      finishing = true;
      cleanup();

      const decoded = image.decode?.() ?? Promise.resolve();
      void decoded
        .catch(() => {
          if (!image.complete || image.naturalWidth === 0) {
            throw new Error(`Card image could not be decoded: ${src}`);
          }
        })
        .then(() => resolve(image), reject);
    };

    const fail = () => {
      if (finishing) return;
      finishing = true;
      cleanup();
      reject(new Error(`Card image could not be loaded: ${src}`));
    };

    image.addEventListener("load", finish, { once: true });
    image.addEventListener("error", fail, { once: true });
    image.src = src;

    if (image.complete) {
      if (image.naturalWidth > 0) finish();
      else fail();
    }
  })
    .then((image) => {
      entry.settled = true;
      entry.pixels = image.naturalWidth * image.naturalHeight;
      trimDecodedImages();
      return image;
    })
    .catch((error) => {
      // 失败结果不写死在缓存中，之后的抽卡或重新进入查看器仍可重试。
      decodedImageCache.delete(src);
      throw error;
    });

  entry.promise = request;
  decodedImageCache.set(src, entry);
  return request;
}

export function preloadCardImages(
  sources: readonly string[],
  priority: ImagePriority = "auto",
) {
  return Promise.allSettled(
    [...new Set(sources)].map((src) => preloadCardImage(src, priority)),
  );
}

export async function preloadCardImagesWithRetry(
  sources: readonly string[],
  priority: ImagePriority = "auto",
  maxAttempts = 2,
) {
  let remaining = [...new Set(sources)];
  const attempts = Math.max(1, Math.floor(maxAttempts));

  for (
    let attempt = 0;
    attempt < attempts && remaining.length > 0;
    attempt += 1
  ) {
    const currentSources = remaining;
    const results = await Promise.allSettled(
      currentSources.map((src) => preloadCardImage(src, priority)),
    );
    remaining = currentSources.filter(
      (_, index) => results[index].status === "rejected",
    );

    if (remaining.length > 0 && attempt + 1 < attempts) {
      await new Promise<void>((resolve) => {
        window.setTimeout(resolve, 260 * (attempt + 1));
      });
    }
  }

  return remaining;
}
