import assert from "node:assert/strict";
import { access, readFile, readdir, stat } from "node:fs/promises";
import test from "node:test";

async function render(pathname = "/") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${pathname}`, {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders the draw ritual with a direct gallery entry", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<title>当下卡 · 回到此刻<\/title>/);
  assert.match(html, /<h1 class="sr-only" id="draw-title">抽一张当下卡<\/h1>/);
  assert.doesNotMatch(html, /停一下，抽一张当下卡/);
  assert.match(html, /浏览全部/);
  assert.doesNotMatch(html, /↗/);
  assert.match(html, /aria-label="抽一张当下卡"/);
  assert.match(html, /正在唤醒此刻/);
  assert.match(html, /\/cards\/back\/aperture-v1\.webp/);
  assert.match(html, /https:\/\/presence-cards\.surge\.sh\/og\.png/);
  assert.match(html, /href="\/favicon\.png"/);
  assert.doesNotMatch(html, /3D LAB|对比实验|窄束高亮/);
});

test("server-renders a full-screen flowing gallery", async () => {
  const response = await render("/gallery");
  assert.equal(response.status, 200);
  const html = await response.text();

  assert.match(html, /流动画廊/);
  assert.match(html, /<title>流动画廊 · 当下卡<\/title>/);
  assert.match(html, /aria-label="全部当下卡"/);
  assert.match(html, /\/cards\/front\/thumb\/senses\.webp/);
  assert.match(html, /让卡片流动 · 轻触展开/);
  assert.doesNotMatch(html, /carousel|banner/i);
});

test("keeps the lean Three.js material, shared cache, and motion constraints explicit", async () => {
  const [
    page,
    drawHome,
    homeEntry,
    galleryEntry,
    siteNavigation,
    gallery,
    threeCard,
    deviceTilt,
    cardBackRelief,
    imageCache,
    textureCache,
    cards,
    css,
    packageJson,
  ] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/draw-home.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/home-entry.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/gallery/gallery-entry.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/site-navigation.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/gallery/gallery-flow.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/three-card.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/device-tilt.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/card-back-relief.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/card-image-cache.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/card-texture-cache.ts", import.meta.url), "utf8"),
    readFile(new URL("../content/cards.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);

  assert.match(page, /<HomeEntry/);
  assert.match(drawHome, /lazy\(async \(\) =>/);
  assert.match(drawHome, /await import\("\.\/three-card"\)/);
  assert.match(drawHome, /import \{ CARD_BACK, cards \} from "@\/content\/cards"/);
  assert.match(drawHome, /<ThreeCard/);
  assert.match(drawHome, /useDeviceTilt/);
  assert.match(drawHome, /<MotionEntryGate/);
  assert.match(drawHome, /deviceTiltRef={deviceTilt\.inputRef}/);
  assert.match(drawHome, /const flipDuration = reducedMotion \|\| staticFallback \? 180 : 1500/);
  assert.match(drawHome, /preloadCardImages/);
  assert.match(drawHome, /randomCardIndex\(\)/);
  assert.match(drawHome, /const DRAW_PREFETCH_COUNT = 3/);
  assert.match(drawHome, /drawQueueRef/);
  assert.match(drawHome, /shuffledCardIndices/);
  assert.match(drawHome, /preloadDrawQueue\(drawQueueRef\.current\)/);
  assert.match(drawHome, /if \(!textureDidLoad\) setCardReady\(false\)/);
  assert.match(drawHome, /sessionStorage\.setItem\(DRAW_SESSION_KEY/);
  assert.doesNotMatch(drawHome, /requestIdleCallback/);
  assert.match(drawHome, /await preloadCardImages/);
  assert.match(drawHome, /const textureDidLoad = await Promise\.race/);
  assert.match(drawHome, /className={`card-load-cover/);
  assert.match(drawHome, /<RitualLoader variant="card"/);
  assert.match(drawHome, /onFlip={flipCard}/);
  assert.match(drawHome, /onClick={handleDrawButtonClick}/);
  assert.match(drawHome, /const DEBUG_TRIPLE_CLICK_WINDOW = 720/);
  assert.match(drawHome, /debugClickSequenceRef/);
  assert.match(drawHome, /debugMode={debugMode}/);
  assert.match(drawHome, /onNavigateGallery/);
  assert.doesNotMatch(drawHome, /onFlip={drawCard}/);
  assert.match(drawHome, /onReady=/);
  assert.match(drawHome, /点击按钮抽卡 · 点击卡片翻面/);
  assert.doesNotMatch(drawHome, /CardEdges|surface-response|CSS 固定光源/);

  assert.match(homeEntry, /loadGalleryFlow/);
  assert.match(homeEntry, /navigate\("gallery"\)/);
  assert.match(galleryEntry, /loadDrawHome/);
  assert.match(galleryEntry, /navigate\("draw"\)/);
  assert.match(siteNavigation, /window\.history\.pushState/);
  assert.match(siteNavigation, /__presenceCardsView/);
  assert.match(siteNavigation, /document\.title = VIEW_TITLES\[view\]/);

  assert.match(gallery, /preloadCardImages/);
  assert.match(gallery, /viewer-card-placeholder/);
  assert.match(gallery, /galleryReady/);
  assert.match(gallery, /preloadCardImagesWithRetry/);
  assert.match(gallery, /galleryLoadFailed/);
  assert.match(gallery, /gallery-load-retry/);
  assert.match(gallery, /gallery-tile-placeholder/);
  assert.match(gallery, /GALLERY_INITIAL_PRELOAD_COUNT = 15/);
  assert.match(gallery, /loading={shouldLoadEagerly \? "eager" : "lazy"}/);
  assert.match(gallery, /onNavigateHome/);
  assert.match(gallery, /<RitualLoader variant="gallery"/);
  assert.match(gallery, /WINDOWED_GALLERY_THRESHOLD = 60/);
  assert.match(gallery, /new URLSearchParams\(window\.location\.search\)/);
  assert.match(gallery, /window\.history\.replaceState/);
  assert.match(gallery, /event\.key === "Tab"/);
  assert.match(gallery, /useDeviceTilt/);
  assert.match(gallery, /<MotionEntryGate/);
  assert.match(gallery, /has-device-tilt/);
  assert.match(gallery, /deviceTiltRef={deviceTilt\.inputRef}/);

  assert.match(css, /--card-depth:\s*1px/);
  assert.match(css, /--card-radius:\s*16px/);
  assert.match(css, /--flip-duration:\s*1500ms/);
  assert.match(css, /--ink:\s*#171c1d/);
  assert.match(css, /\.draw-ritual\s*\{/);
  assert.match(css, /grid-template-rows:\s*minmax\(0, 1fr\) auto/);
  assert.match(css, /width:\s*min\(66vw, 18rem\)/);
  assert.match(css, /\.draw-actions p\s*\{\s*display:\s*block/);
  assert.match(css, /\.viewer-card-stage::before/);
  assert.match(css, /\.motion-entry-gate/);
  assert.match(css, /\.gallery-page\.has-device-tilt \.gallery-tile/);
  assert.match(css, /\.gallery-streams\s*\{/);
  assert.match(css, /\.three-card-button\.is-debugging/);
  assert.doesNotMatch(css, /\.card-face|\.card-edge|\.surface-response/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);

  assert.match(threeCard, /new WebGLRenderer/);
  assert.match(threeCard, /Math\.min\(Math\.max\(window\.devicePixelRatio, 1\.5\), 2\)/);
  assert.match(threeCard, /acquireCardTexture\(CARD_BACK\.src, renderer\)/);
  assert.match(threeCard, /releaseCardTexture\(CARD_BACK\.src\)/);
  assert.match(threeCard, /color: "#111718"/);
  assert.match(threeCard, /notifyWhenReady/);
  assert.doesNotMatch(threeCard, /TextureLoader/);
  assert.match(threeCard, /const CARD_DEPTH = 0\.005/);
  assert.match(threeCard, /const POINTER_RELEASE_RATIO = 0\.52/);
  assert.match(threeCard, /const LIGHTING =/);
  assert.match(threeCard, /exposure: 1\.18/);
  assert.match(threeCard, /spotIntensity: 46/);
  // 卡面材质定案为 B″：自发光管整卡亮度，clearcoat 管反光总量，两者分开调。
  assert.match(threeCard, /const FACE_MATERIAL =/);
  assert.match(threeCard, /emissiveIntensity: 0\.24/);
  assert.match(threeCard, /roughness: 0\.88/);
  assert.match(threeCard, /clearcoat: 0\.03/);
  // 深度视差：着色器读的是线上 RGB 产物（R 深度 / G 37px 扩张 / B 边缘风险），
  // 不是四通道母版；uPointer 的 y 向上为正，与屏幕坐标相反。
  assert.match(threeCard, /resolveDepthSurface\(vMapUv\)/);
  assert.match(threeCard, /depthData\.g - depthData\.r/);
  assert.match(threeCard, /-MathUtils\.radToDeg\(tiltX\) \/ 12/);
  assert.match(threeCard, /dataTexture: true/);
  assert.match(threeCard, /spotAngle: 0\.28/);
  assert.match(threeCard, /toneMapping = NeutralToneMapping/);
  assert.match(threeCard, /toneMappingExposure = LIGHTING\.exposure/);
  assert.match(threeCard, /const goldEdgeMaterial = new MeshPhysicalMaterial/);
  assert.match(threeCard, /new Mesh\(bodyGeometry, \[capMaterial, goldEdgeMaterial\]\)/);
  assert.match(threeCard, /window\.addEventListener\("pointermove", handlePointerMove/);
  assert.match(threeCard, /MathUtils\.smoothstep/);
  assert.match(threeCard, /onPointerDown=/);
  assert.match(threeCard, /onPointerCancel=/);
  assert.match(threeCard, /moved > 7/);
  assert.match(threeCard, /deviceTiltRef/);
  assert.match(threeCard, /deviceTiltActive/);
  assert.match(threeCard, /const DEBUG_ROTATION_PER_PIXEL = 0\.012/);
  assert.match(threeCard, /debugScaleTargetRef/);
  assert.match(threeCard, /onWheel=/);
  assert.match(threeCard, /const idleTiltX =/);
  assert.match(threeCard, /const idleTiltY =/);
  assert.match(threeCard, /const idleLift =/);
  assert.match(threeCard, /document\.visibilityState/);
  assert.match(threeCard, /new IntersectionObserver/);
  assert.match(threeCard, /webglcontextlost/);
  assert.match(threeCard, /three-static-fallback/);
  // onBeforeCompile 现在是深度视差所必需的，不再禁止；但注入点必须仅限于
  // map / emissivemap 两处采样，不要再长回当初被废弃的那套自定义着色器。
  assert.match(threeCard, /frontMaterial\.onBeforeCompile/);
  assert.match(threeCard, /customProgramCacheKey/);
  assert.doesNotMatch(threeCard, /vCardDepth|goldCore/);
  assert.doesNotMatch(threeCard, /LineLoop|PointLight/);
  assert.match(threeCard, /flipTurns \* Math\.PI/);
  assert.doesNotMatch(threeCard, /@react-three\/fiber|<Canvas|useFrame|useLoader/);

  assert.match(deviceTilt, /const requestPermission = orientationEvent\.requestPermission/);
  assert.match(deviceTilt, /status === "needs-gesture"/);
  assert.match(deviceTilt, /permission === "granted" \? "granted" : "denied"/);
  assert.match(deviceTilt, /status === "direct"/);
  assert.doesNotMatch(deviceTilt, /needs-retry|轻触重试/);

  assert.match(cardBackRelief, /new CanvasTexture/);
  assert.match(cardBackRelief, /const seam =/);
  assert.match(cardBackRelief, /const diamond =/);
  assert.match(cardBackRelief, /printed rings deliberately stay flat/);
  assert.doesNotMatch(cardBackRelief, /radius:|RINGS|recessedRings/);

  assert.match(imageCache, /const MAX_DECODED_IMAGES = 48/);
  assert.match(imageCache, /const MAX_DECODED_PIXELS = 12_000_000/);
  assert.match(imageCache, /const decodedImageCache = new Map/);
  assert.match(imageCache, /image\.decode/);
  assert.match(imageCache, /Promise\.allSettled/);
  assert.match(imageCache, /preloadCardImagesWithRetry/);
  assert.match(textureCache, /const MAX_UNUSED_TEXTURES = 4/);
  assert.match(textureCache, /const textureCache = new Map/);
  assert.match(textureCache, /texture\.generateMipmaps = false/);
  assert.match(textureCache, /texture\.minFilter = LinearFilter/);
  assert.match(textureCache, /renderer\.capabilities\.getMaxAnisotropy/);

  assert.match(cards, /\/cards\/front\/full\/senses\.webp/);
  assert.match(cards, /\/cards\/front\/thumb\/senses\.webp/);
  assert.match(cards, /\/cards\/back\/aperture-v1\.webp/);

  assert.match(packageJson, /"gsap": "3\.15\.0"/);
  assert.match(packageJson, /"three": "0\.180\.0"/);
  assert.doesNotMatch(packageJson, /@react-three\/fiber/);
  assert.doesNotMatch(packageJson, /drizzle/);
  await access(new URL("../public/cards/back/aperture-v1.webp", import.meta.url));
  await access(new URL("../public/cards/front/full/senses.webp", import.meta.url));
  await access(new URL("../public/cards/front/thumb/senses.webp", import.meta.url));
  await access(new URL("../public/favicon.png", import.meta.url));
  await access(new URL("../public/og.png", import.meta.url));

  const chunkDirectory = new URL("../dist/client/_next/static/chunks/", import.meta.url);
  const chunkNames = await readdir(chunkDirectory);
  const threeChunk = chunkNames.find((name) => name.startsWith("three-card-"));
  assert.ok(threeChunk, "Three.js should stay in a lazy-loaded chunk");
  const threeChunkStats = await stat(new URL(threeChunk, chunkDirectory));
  assert.ok(threeChunkStats.size < 700_000, "Three.js chunk should stay bounded");
});
