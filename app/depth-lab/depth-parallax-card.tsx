"use client";

import { createCardBackReliefTexture } from "@/app/card-back-relief";
import { CARD_BACK } from "@/content/cards";
import { gsap } from "gsap";
import Image from "next/image";
import {
  AmbientLight,
  ClampToEdgeWrapping,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
  LinearFilter,
  MathUtils,
  Mesh,
  MeshPhysicalMaterial,
  NeutralToneMapping,
  PerspectiveCamera,
  Scene,
  Shape,
  ShapeGeometry,
  SpotLight,
  SRGBColorSpace,
  Texture,
  TextureLoader,
  Vector2,
  WebGLRenderer,
} from "three";
import {
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import styles from "./depth-lab.module.css";

const CARD_WIDTH = 1.54;
const CARD_HEIGHT = 2.74;
const CARD_DEPTH = 0.005;
const CARD_RADIUS = 0.072;
const CARD_ASPECT = 941 / 1672;
const FACE_OFFSET = CARD_DEPTH / 2 + 0.002;
const CAMERA_DISTANCE = 4.55;
const CANVAS_HEIGHT_SCALE = 1.18;

const LIGHTING = {
  exposure: 1.18,
  ambient: 1.34,
  hemisphere: 0.84,
  directional: 0.48,
  spotIntensity: 46,
  spotAngle: 0.28,
  spotPenumbra: 0.48,
} as const;

// 整卡旋转幅度：所有方案共用，差别只在卡面材质。
const TILT_DEGREES = { yaw: 18, pitch: -12 } as const;

// 各方案唯一的差异点。自发光把彩图按比例叠回光照结果之上，压平跨卡面的
// 明暗梯度；roughness / clearcoat 则是从物理侧削掉漆面反光。
const FACE_MATERIALS = {
  current: {
    emissiveIntensity: 0,
    roughness: 0.7,
    clearcoat: 0.12,
    clearcoatRoughness: 0.68,
  },
  clarity: {
    emissiveIntensity: 0.24,
    roughness: 0.82,
    clearcoat: 0.06,
    clearcoatRoughness: 0.82,
  },
  // 保持 B 的自发光（亮度不动），只砍镜面反射层。实测表明这批近黑底的画上，
  // "被斜照的板子"那个观感主要由清漆层贡献，与自发光无关，两者可以拆开调。
  "clarity-matte": {
    emissiveIntensity: 0.24,
    roughness: 0.88,
    clearcoat: 0.03,
    clearcoatRoughness: 0.82,
  },
} as const;

const MODE_LABELS = {
  current: "当前完整",
  clarity: "视差优先",
  "clarity-matte": "视差优先·去漆面",
} as const;

export type PresentationMode = keyof typeof FACE_MATERIALS;
export type SharedPointer = {
  x: number;
  y: number;
  active: boolean;
  source: "idle" | "pointer" | "motion";
};
type PointerGesture = {
  active: boolean;
  pointerId: number;
  startX: number;
  startY: number;
};

const depthSearchShader = /* glsl */ `
  uniform sampler2D uOcclusion;
  uniform vec2 uPointer;
  uniform vec2 uDepthTexel;
  uniform float uIntensity;

  // map_fragment 解出的重投影 UV，自发光阶段直接复用，省掉第二次搜索。
  vec2 gDepthUv = vec2(0.5);

  float protectedArtworkMask(vec2 uv) {
    float side = smoothstep(0.055, 0.115, uv.x) *
      smoothstep(0.055, 0.115, 1.0 - uv.x);
    float top = smoothstep(0.04, 0.095, 1.0 - uv.y);
    float title = smoothstep(0.18, 0.275, uv.y);
    return side * top * title;
  }

  vec4 evaluateDepthCandidate(
    vec2 baseUv,
    vec2 travel,
    float travelPosition
  ) {
    vec2 candidateUv = clamp(
      baseUv + travel * travelPosition,
      vec2(0.002),
      vec2(0.998)
    );
    // 读的是线上 RGB 产物：R 原始深度、G 37px 前景扩张、B 边缘风险。
    // 不是四通道母版——母版的对应通道是 R / B / A，照搬会取错。
    vec4 depthData = texture2D(uOcclusion, candidateUv);
    float foregroundTransition = smoothstep(0.018, 0.16, depthData.g - depthData.r);
    float solveDepth = mix(depthData.r, depthData.g, foregroundTransition * 0.72);
    float shapedDepth = smoothstep(0.07, 0.93, solveDepth);
    vec2 projectedUv = candidateUv +
      uPointer * (shapedDepth - 0.48) * 0.029 * uIntensity *
      protectedArtworkMask(candidateUv);
    float projectionError = length((projectedUv - baseUv) / uDepthTexel);
    float edgeRisk = smoothstep(0.035, 0.2, depthData.b);
    float foregroundBias = shapedDepth * (0.42 + edgeRisk * 0.38);
    return vec4(candidateUv, projectionError, projectionError - foregroundBias);
  }

  vec2 depthSearchProjection(vec2 uv) {
    if (length(uPointer) < 0.01 || uIntensity < 0.01) return uv;
    vec2 travel = uPointer * 0.029 * uIntensity;
    vec2 bestUv = uv;
    float bestScore = 100000.0;

    for (int index = 0; index < 18; index++) {
      float travelPosition = -0.6 + float(index) * (1.2 / 17.0);
      vec4 candidate = evaluateDepthCandidate(uv, travel, travelPosition);
      if (candidate.w < bestScore) {
        bestScore = candidate.w;
        bestUv = candidate.xy;
      }
    }

    return bestUv;
  }

  vec2 resolveDepthSurface(vec2 uv) {
    gDepthUv = depthSearchProjection(uv);
    return gDepthUv;
  }
`;

function createRoundedShape() {
  const halfWidth = CARD_WIDTH / 2;
  const halfHeight = CARD_HEIGHT / 2;
  const radius = CARD_RADIUS;
  const shape = new Shape();

  shape.moveTo(-halfWidth + radius, -halfHeight);
  shape.lineTo(halfWidth - radius, -halfHeight);
  shape.quadraticCurveTo(halfWidth, -halfHeight, halfWidth, -halfHeight + radius);
  shape.lineTo(halfWidth, halfHeight - radius);
  shape.quadraticCurveTo(halfWidth, halfHeight, halfWidth - radius, halfHeight);
  shape.lineTo(-halfWidth + radius, halfHeight);
  shape.quadraticCurveTo(-halfWidth, halfHeight, -halfWidth, halfHeight - radius);
  shape.lineTo(-halfWidth, -halfHeight + radius);
  shape.quadraticCurveTo(-halfWidth, -halfHeight, -halfWidth + radius, -halfHeight);

  return shape;
}

function createFaceGeometry() {
  const geometry = new ShapeGeometry(createRoundedShape(), 12);
  const positions = geometry.attributes.position;
  const uv = geometry.attributes.uv;

  for (let index = 0; index < positions.count; index += 1) {
    uv.setXY(
      index,
      positions.getX(index) / CARD_WIDTH + 0.5,
      positions.getY(index) / CARD_HEIGHT + 0.5,
    );
  }

  uv.needsUpdate = true;
  return geometry;
}

function createBodyGeometry() {
  const geometry = new ExtrudeGeometry(createRoundedShape(), {
    depth: CARD_DEPTH,
    steps: 1,
    curveSegments: 12,
    bevelEnabled: true,
    bevelSegments: 4,
    bevelSize: 0.0008,
    bevelThickness: 0.0005,
  });

  geometry.translate(0, 0, -CARD_DEPTH / 2);
  geometry.computeVertexNormals();
  return geometry;
}

function prepareTexture(
  texture: Texture,
  renderer: WebGLRenderer,
  colorTexture = false,
) {
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  if (colorTexture) texture.colorSpace = SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

function normalizedPointer(event: ReactPointerEvent<HTMLButtonElement>) {
  const bounds = event.currentTarget.getBoundingClientRect();
  return {
    x: MathUtils.clamp(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      -1,
      1,
    ),
    y: MathUtils.clamp(
      1 - ((event.clientY - bounds.top) / bounds.height) * 2,
      -1,
      1,
    ),
    active: true,
  };
}

export function DepthParallaxCard({
  frontSrc,
  occlusionSrc,
  alt,
  intensity,
  presentationMode,
  pointerRef,
  onSettled,
}: {
  frontSrc: string;
  occlusionSrc: string;
  alt: string;
  intensity: number;
  presentationMode: PresentationMode;
  pointerRef: RefObject<SharedPointer>;
  onSettled?: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gestureRef = useRef<PointerGesture>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
  });
  const suppressClickRef = useRef(false);
  const intensityRef = useRef(intensity);
  const onSettledRef = useRef(onSettled);
  const motionRef = useRef({ flip: 0, lift: 0 });
  const initializedFlipRef = useRef(false);
  const [flipTurns, setFlipTurns] = useState(0);
  const [flipping, setFlipping] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    intensityRef.current = intensity;
  }, [intensity]);

  useEffect(() => {
    onSettledRef.current = onSettled;
  }, [onSettled]);

  useEffect(() => {
    const targetFlip = flipTurns * Math.PI;
    if (!initializedFlipRef.current) {
      initializedFlipRef.current = true;
      motionRef.current.flip = targetFlip;
      return;
    }

    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (reducedMotion) {
      motionRef.current.flip = targetFlip;
      motionRef.current.lift = 0;
      const completionFrame = requestAnimationFrame(() => setFlipping(false));
      return () => cancelAnimationFrame(completionFrame);
    }

    const timeline = gsap.timeline({ onComplete: () => setFlipping(false) });
    timeline
      .to(
        motionRef.current,
        { flip: targetFlip, duration: 1.5, ease: "power2.inOut" },
        0,
      )
      .to(
        motionRef.current,
        { lift: 0.13, duration: 0.75, ease: "power2.out" },
        0,
      )
      .to(
        motionRef.current,
        { lift: 0, duration: 0.75, ease: "power2.in" },
        0.75,
      );

    return () => timeline.kill();
  }, [flipTurns]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = canvas?.parentElement;
    if (!canvas || !container) return;

    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        powerPreference: "high-performance",
      });
    } catch {
      const failureFrame = requestAnimationFrame(() => {
        setFailed(true);
        onSettledRef.current?.();
      });
      return () => cancelAnimationFrame(failureFrame);
    }

    renderer.setClearAlpha(0);
    renderer.setPixelRatio(
      Math.min(Math.max(window.devicePixelRatio || 1, 1.5), 2),
    );
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = NeutralToneMapping;
    renderer.toneMappingExposure = LIGHTING.exposure;

    const scene = new Scene();
    const camera = new PerspectiveCamera(36, CARD_ASPECT, 0.1, 20);
    camera.position.set(0, 0, CAMERA_DISTANCE * CANVAS_HEIGHT_SCALE);
    const card = new Group();
    scene.add(card);

    scene.add(new AmbientLight("#f5f8f5", LIGHTING.ambient));
    scene.add(
      new HemisphereLight("#edf7f6", "#303838", LIGHTING.hemisphere),
    );
    const fixedLight = new SpotLight(
      "#fffdf7",
      LIGHTING.spotIntensity,
      9,
      LIGHTING.spotAngle,
      LIGHTING.spotPenumbra,
      2,
    );
    fixedLight.position.set(-1.65, 2.05, 3.45);
    scene.add(fixedLight, fixedLight.target);
    const neutralFill = new DirectionalLight(
      "#e7f0ed",
      LIGHTING.directional,
    );
    neutralFill.position.set(1.8, 0.8, 3.5);
    scene.add(neutralFill);

    let mounted = true;
    let pageVisible = document.visibilityState !== "hidden";
    let inViewport = true;
    let frameId = 0;
    let frameScheduled = false;
    let previousTime = performance.now();
    let currentX = 0;
    let currentY = 0;
    let bodyGeometry: ExtrudeGeometry | null = null;
    let faceGeometry: ShapeGeometry | null = null;
    let capMaterial: MeshPhysicalMaterial | null = null;
    let edgeMaterial: MeshPhysicalMaterial | null = null;
    let frontMaterial: MeshPhysicalMaterial | null = null;
    let backMaterial: MeshPhysicalMaterial | null = null;
    let imageTexture: Texture | null = null;
    let occlusionTexture: Texture | null = null;
    let backTexture: Texture | null = null;
    let backReliefTexture: Texture | null = null;
    let meshesReady = false;
    const parallaxPointer = new Vector2();
    const parallaxIntensity = { value: intensityRef.current };
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;

    const shouldRender = () => mounted && pageVisible && inViewport && meshesReady;
    const stopFrame = () => {
      if (!frameScheduled) return;
      cancelAnimationFrame(frameId);
      frameScheduled = false;
    };
    const scheduleFrame = () => {
      if (frameScheduled || !shouldRender()) return;
      previousTime = performance.now();
      frameScheduled = true;
      frameId = requestAnimationFrame(render);
    };
    const render = (time: number) => {
      frameScheduled = false;
      if (!shouldRender()) return;
      const delta = Math.min(0.05, Math.max(0.001, (time - previousTime) / 1000));
      previousTime = time;
      const pointer = pointerRef.current;
      const seconds = time / 1000;
      const targetX = pointer.active
        ? pointer.x
        : reducedMotion
          ? 0
          : Math.sin(seconds * 0.31 + 1.2) * 0.1;
      const targetY = pointer.active
        ? pointer.y
        : reducedMotion
          ? 0
          : Math.sin(seconds * 0.38) * 0.075;

      currentX = MathUtils.damp(currentX, targetX, 8, delta);
      currentY = MathUtils.damp(currentY, targetY, 8, delta);
      container.parentElement?.style.setProperty(
        "--depth-shadow-x",
        `${currentX * -13}px`,
      );
      container.parentElement?.style.setProperty(
        "--depth-shadow-y",
        `${13 - currentY * 7}px`,
      );
      parallaxPointer.set(currentX, currentY);
      parallaxIntensity.value = intensityRef.current;
      card.rotation.x = MathUtils.degToRad(currentY * TILT_DEGREES.pitch);
      card.rotation.y =
        motionRef.current.flip +
        MathUtils.degToRad(currentX * TILT_DEGREES.yaw);
      const idleLift = reducedMotion ? 0 : Math.sin(seconds * 0.52) * 0.012;
      card.position.y = motionRef.current.lift * 0.18 + idleLift;
      card.position.z = motionRef.current.lift + idleLift * 0.36;
      renderer.render(scene, camera);
      scheduleFrame();
    };
    const resize = () => {
      const { width, height } = container.getBoundingClientRect();
      if (!width || !height) return;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
      if (meshesReady) renderer.render(scene, camera);
    };

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    resize();
    const intersectionObserver = new IntersectionObserver(
      ([entry]) => {
        inViewport = entry?.isIntersecting ?? true;
        if (inViewport) scheduleFrame();
        else stopFrame();
      },
      { rootMargin: "120px" },
    );
    intersectionObserver.observe(container);
    const handleVisibility = () => {
      pageVisible = document.visibilityState !== "hidden";
      if (pageVisible) scheduleFrame();
      else stopFrame();
    };
    const contextLost = (event: Event) => {
      event.preventDefault();
      stopFrame();
      setFailed(true);
    };
    document.addEventListener("visibilitychange", handleVisibility);
    canvas.addEventListener("webglcontextlost", contextLost);

    const loader = new TextureLoader();
    void Promise.all([
      loader.loadAsync(frontSrc),
      loader.loadAsync(occlusionSrc),
      loader.loadAsync(CARD_BACK.src),
    ])
      .then(([loadedImage, loadedOcclusion, loadedBack]) => {
        if (!mounted) {
          loadedImage.dispose();
          loadedOcclusion.dispose();
          loadedBack.dispose();
          return;
        }

        imageTexture = prepareTexture(loadedImage, renderer, true);
        occlusionTexture = prepareTexture(loadedOcclusion, renderer);
        backTexture = prepareTexture(loadedBack, renderer, true);
        backReliefTexture = createCardBackReliefTexture(renderer);

        bodyGeometry = createBodyGeometry();
        faceGeometry = createFaceGeometry();
        capMaterial = new MeshPhysicalMaterial({
          color: "#191a18",
          roughness: 0.66,
          metalness: 0.08,
        });
        edgeMaterial = new MeshPhysicalMaterial({
          color: "#b58435",
          emissive: "#3a2107",
          emissiveIntensity: 0.22,
          roughness: 0.46,
          metalness: 0.52,
          clearcoat: 0.18,
          clearcoatRoughness: 0.58,
        });
        const face = FACE_MATERIALS[presentationMode];
        const selfLit = face.emissiveIntensity > 0;
        frontMaterial = new MeshPhysicalMaterial({
          color: "#ffffff",
          map: imageTexture,
          emissive: selfLit ? "#ffffff" : "#000000",
          emissiveMap: selfLit ? imageTexture : null,
          emissiveIntensity: face.emissiveIntensity,
          roughness: face.roughness,
          metalness: 0.01,
          clearcoat: face.clearcoat,
          clearcoatRoughness: face.clearcoatRoughness,
        });
        frontMaterial.onBeforeCompile = (shader) => {
          shader.uniforms.uOcclusion = { value: occlusionTexture };
          shader.uniforms.uPointer = { value: parallaxPointer };
          shader.uniforms.uDepthTexel = {
            value: new Vector2(1 / 941, 1 / 1672),
          };
          shader.uniforms.uIntensity = parallaxIntensity;
          shader.fragmentShader = shader.fragmentShader
            .replace(
              "#include <map_pars_fragment>",
              `#include <map_pars_fragment>\n${depthSearchShader}`,
            )
            .replace(
              "#include <map_fragment>",
              `
                #ifdef USE_MAP
                  vec4 sampledDiffuseColor = texture2D(
                    map,
                    resolveDepthSurface(vMapUv)
                  );
                  #ifdef DECODE_VIDEO_TEXTURE
                    sampledDiffuseColor = sRGBTransferEOTF(sampledDiffuseColor);
                  #endif
                  diffuseColor *= sampledDiffuseColor;
                #endif
              `,
            )
            .replace(
              "#include <emissivemap_fragment>",
              `
                #ifdef USE_EMISSIVEMAP
                  vec4 emissiveColor = texture2D(emissiveMap, gDepthUv);
                  totalEmissiveRadiance *= emissiveColor.rgb;
                #endif
              `,
            );
        };
        frontMaterial.customProgramCacheKey = () =>
          `depth-lab-search-v2-${presentationMode}`;
        backMaterial = new MeshPhysicalMaterial({
          color: "#ffffff",
          map: backTexture,
          emissive: "#ffffff",
          emissiveMap: backTexture,
          emissiveIntensity: 0.012,
          roughness: 0.86,
          roughnessMap: backReliefTexture,
          metalness: 0.62,
          metalnessMap: backReliefTexture,
          bumpMap: backReliefTexture,
          bumpScale: 0.36,
          clearcoat: 0.18,
          clearcoatRoughness: 0.74,
        });

        card.add(new Mesh(bodyGeometry, [capMaterial, edgeMaterial]));
        const frontFace = new Mesh(faceGeometry, frontMaterial);
        frontFace.position.z = FACE_OFFSET;
        card.add(frontFace);
        const backFace = new Mesh(faceGeometry, backMaterial);
        backFace.position.z = -FACE_OFFSET;
        backFace.rotation.y = Math.PI;
        card.add(backFace);

        meshesReady = true;
        resize();
        renderer.render(scene, camera);
        requestAnimationFrame(() => {
          if (mounted) {
            setReady(true);
            onSettledRef.current?.();
          }
        });
        scheduleFrame();
      })
      .catch(() => {
        if (mounted) {
          setFailed(true);
          onSettledRef.current?.();
        }
      });

    return () => {
      mounted = false;
      stopFrame();
      document.removeEventListener("visibilitychange", handleVisibility);
      canvas.removeEventListener("webglcontextlost", contextLost);
      intersectionObserver.disconnect();
      resizeObserver.disconnect();
      bodyGeometry?.dispose();
      faceGeometry?.dispose();
      capMaterial?.dispose();
      edgeMaterial?.dispose();
      frontMaterial?.dispose();
      backMaterial?.dispose();
      imageTexture?.dispose();
      occlusionTexture?.dispose();
      backTexture?.dispose();
      backReliefTexture?.dispose();
      renderer.dispose();
    };
  }, [frontSrc, occlusionSrc, pointerRef, presentationMode]);

  const updatePointer = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const pointer: SharedPointer = {
      ...normalizedPointer(event),
      source: "pointer",
    };
    pointerRef.current = pointer;
    event.currentTarget.style.setProperty(
      "--depth-shadow-x",
      `${pointer.x * -13}px`,
    );
    event.currentTarget.style.setProperty(
      "--depth-shadow-y",
      `${13 - pointer.y * 7}px`,
    );
  };
  const releasePointer = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (gestureRef.current.pointerId !== event.pointerId) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    gestureRef.current.active = false;
    if (event.pointerType !== "mouse") {
      pointerRef.current = {
        ...pointerRef.current,
        active: false,
        source: "idle",
      };
      event.currentTarget.style.setProperty("--depth-shadow-x", "0px");
      event.currentTarget.style.setProperty("--depth-shadow-y", "13px");
      event.currentTarget.blur();
    }
  };

  return (
    <button
      type="button"
      className={`${styles.cardStage}${flipping ? ` ${styles.flipping}` : ""}`}
      aria-label={`拖动查看${alt}的${MODE_LABELS[presentationMode]}深度卡片，轻触翻面`}
      aria-pressed={flipTurns % 2 === 0}
      onClick={(event) => {
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          return;
        }
        if (!flipping) {
          setFlipping(true);
          setFlipTurns((turns) => turns + 1);
        }
        if (event.detail === 0) event.currentTarget.blur();
      }}
      onPointerDown={(event) => {
        gestureRef.current = {
          active: true,
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
        };
        suppressClickRef.current = false;
        event.currentTarget.setPointerCapture(event.pointerId);
        updatePointer(event);
      }}
      onPointerMove={(event) => {
        const gesture = gestureRef.current;
        if (event.pointerType === "mouse" || gesture.pointerId === event.pointerId) {
          updatePointer(event);
        }
        if (!gesture.active || gesture.pointerId !== event.pointerId) return;
        if (
          Math.hypot(
            event.clientX - gesture.startX,
            event.clientY - gesture.startY,
          ) > 7
        ) {
          suppressClickRef.current = true;
        }
      }}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") updatePointer(event);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse" && !gestureRef.current.active) {
          pointerRef.current = {
            ...pointerRef.current,
            active: false,
            source: "idle",
          };
        }
      }}
      onPointerUp={releasePointer}
      onPointerCancel={(event) => {
        suppressClickRef.current = false;
        releasePointer(event);
      }}
    >
      <span className={styles.cardGlow} aria-hidden="true" />
      <span className={styles.cardShadow} aria-hidden="true" />
      <span className={styles.canvasFrame}>
        <canvas ref={canvasRef} aria-hidden="true" />
      </span>
      {!ready && !failed ? (
        <span className={styles.loading}>载入完整卡片…</span>
      ) : null}
      {failed ? (
        <Image
          className={styles.fallbackImage}
          src={frontSrc}
          alt={alt}
          fill
          sizes="(max-width: 720px) 68vw, 304px"
          unoptimized
        />
      ) : null}
    </button>
  );
}
