"use client";

type ImagePriority = "high" | "low" | "auto";

const decodedImageCache = new Map<string, Promise<HTMLImageElement>>();

export function preloadCardImage(
  src: string,
  priority: ImagePriority = "auto",
) {
  const cached = decodedImageCache.get(src);
  if (cached) return cached;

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
  }).catch((error) => {
    // 失败结果不写死在缓存中，之后的抽卡或重新进入查看器仍可重试。
    decodedImageCache.delete(src);
    throw error;
  });

  decodedImageCache.set(src, request);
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
