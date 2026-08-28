"use client";

import { CARD_BACK, CARD_DIMENSIONS } from "@/content/cards";
import { createCardBackReliefTexture } from "@/app/card-back-relief";
import { preloadCardImage } from "@/app/card-image-cache";
import type { DeviceTiltInput } from "@/app/device-tilt";
import {
  acquireCardTexture,
  releaseCardTexture,
} from "@/app/card-texture-cache";
import { gsap } from "gsap";
import {
  AmbientLight,
  DataTexture,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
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
  type Texture,
  Vector2,
  WebGLRenderer,
} from "three";
import {
  type RefObject,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

const CARD_WIDTH = 1.54;
const CARD_HEIGHT = 2.74;
const CARD_DEPTH = 0.005;
const CARD_RADIUS = 0.072;
const FACE_OFFSET = CARD_DEPTH / 2 + 0.002;
const POINTER_RELEASE_MIN = 96;
const POINTER_RELEASE_MAX = 180;
const POINTER_RELEASE_RATIO = 0.52;
const CAMERA_DISTANCE = 4.55;
const CANVAS_HEIGHT_SCALE = 1.18;
// 待机微动的幅度。基础波形叠加后约为 ±1.18°（俯仰）/ ±1.78°（偏航），
// 相对跟手范围（±12° / ±18°）只有一成，实际观感偏弱，所以整体放大。
const IDLE_TILT_SCALE = 2.2;
const IDLE_LIFT_SCALE = 1.6;
const DEBUG_ROTATION_PER_PIXEL = 0.012;
const DEBUG_SCALE_MIN = 0.55;
const DEBUG_SCALE_MAX = 2.4;

type PointerTarget = { x: number; y: number };
type PointerGesture = {
  active: boolean;
  pointerId: number;
  startX: number;
  startY: number;
  startRotationX: number;
  startRotationY: number;
};

const LIGHTING = {
  exposure: 1.18,
  ambient: 1.34,
  hemisphere: 0.84,
  directional: 0.48,
  spotIntensity: 46,
  spotAngle: 0.28,
  spotPenumbra: 0.48,
} as const;

// 卡面材质（/depth-lab 里的 B″ 方案）。自发光把画面按比例叠回光照结果之上，压平
// 跨卡面的明暗梯度；低 clearcoat 砍掉那层与画面无关的白色反光——正是它在近黑底上
// 翻倍提亮、把金线细节冲淡。两者各管一头：自发光管亮度，clearcoat 管反光总量。
const FACE_MATERIAL = {
  emissiveIntensity: 0.24,
  roughness: 0.88,
  clearcoat: 0.03,
  clearcoatRoughness: 0.82,
} as const;

// 内部视差：深度图驱动的逐像素重投影。固定 18 步搜索，在指针位移方向上找
// 「投影到当前像素、且尽量靠前」的源像素，从而在遮挡边界产生正确的前后关系。
// 与 /depth-lab 中验证过的实现一致。
const DEPTH_PARALLAX_SHADER = /* glsl */ `
  uniform sampler2D uOcclusion;
  uniform vec2 uPointer;
  uniform vec2 uDepthTexel;
  uniform float uIntensity;

  // map_fragment 解出的重投影 UV，自发光阶段直接复用，省掉第二次搜索。
  vec2 gDepthUv = vec2(0.5);

  // 边框、顶部留白和底部标题栏不参与视差，否则印刷元素会被拉花。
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
    // 通道契约见 docs/卡片深度母版生成流程.md：R 原始深度、G 37px 前景扩张、
    // B 边缘风险。两者之差标示轮廓过渡带，据此偏向前景候选。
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

  vec2 resolveDepthSurface(vec2 uv) {
    if (length(uPointer) < 0.01 || uIntensity < 0.01) {
      gDepthUv = uv;
      return uv;
    }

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

    gDepthUv = bestUv;
    return bestUv;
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

export function ThreeCard({
  frontSrc,
  depthSrc,
  frontAlt,
  frontVisible,
  flipTurns,
  flipping,
  reducedMotion,
  deviceTiltRef,
  debugMode = false,
  active = true,
  onFlip,
  interactionLabel,
  onReady,
  onLoadError,
  onWebGLUnavailable,
}: {
  frontSrc: string;
  /** 内部视差用的深度图。缺省时卡面仍然正常显示，只是没有视差。 */
  depthSrc?: string;
  frontAlt: string;
  frontVisible: boolean;
  flipTurns: number;
  flipping: boolean;
  reducedMotion: boolean;
  deviceTiltRef?: RefObject<DeviceTiltInput>;
  debugMode?: boolean;
  active?: boolean;
  onFlip: () => void;
  interactionLabel?: string;
  onReady?: () => void;
  onLoadError?: () => void;
  onWebGLUnavailable?: () => void;
}) {
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointerTargetRef = useRef<PointerTarget>({ x: 0, y: 0 });
  const pointerInfluenceRef = useRef(0);
  const touchGestureRef = useRef<PointerGesture>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
    startRotationX: 0,
    startRotationY: 0,
  });
  const suppressClickRef = useRef(false);
  const lastPointerWasTouchRef = useRef(false);
  const flippingRef = useRef(flipping);
  const activeRef = useRef(active);
  const debugModeRef = useRef(debugMode);
  const debugRotationRef = useRef({ x: 0, y: 0 });
  const renderedTiltRef = useRef({ x: 0, y: 0 });
  const debugScaleTargetRef = useRef(1);
  const motionRef = useRef({ flip: flipTurns * Math.PI, lift: 0 });
  const frontMaterialRef = useRef<MeshPhysicalMaterial | null>(null);
  const depthUniformsRef = useRef<{
    uOcclusion: { value: Texture };
    uPointer: { value: Vector2 };
    uDepthTexel: { value: Vector2 };
    uIntensity: { value: number };
  } | null>(null);
  // 深度图到位前保持 0；到位后在渲染循环里阻尼淡入，避免视差突然出现。
  const depthTargetRef = useRef(0);
  // 已加载的深度纹理另存一份：主渲染 effect 的依赖（reducedMotion 等）与深度
  // effect 的依赖（depthSrc）不同，前者重跑会重建 uniforms。没有这份引用的话，
  // uOcclusion 会留在被丢弃的旧对象上，视差静默失效。
  const depthTextureRef = useRef<Texture | null>(null);
  const rendererRef = useRef<WebGLRenderer | null>(null);
  const requestedFrontSrcRef = useRef(frontSrc);
  const onReadyRef = useRef(onReady);
  const onLoadErrorRef = useRef(onLoadError);
  const onWebGLUnavailableRef = useRef(onWebGLUnavailable);
  const resumeRenderRef = useRef<() => void>(() => undefined);
  const readinessRef = useRef({
    back: false,
    frontSrc: null as string | null,
    notifiedSrc: null as string | null,
  });

  const notifyWhenReady = useCallback((src: string) => {
    const readiness = readinessRef.current;
    if (
      !readiness.back ||
      readiness.frontSrc !== src ||
      readiness.notifiedSrc === src
    ) {
      return;
    }

    readiness.notifiedSrc = src;
    requestAnimationFrame(() => {
      if (buttonRef.current) onReadyRef.current?.();
    });
  }, []);

  useEffect(() => {
    requestedFrontSrcRef.current = frontSrc;
  }, [frontSrc]);

  useEffect(() => {
    onReadyRef.current = onReady;
    onLoadErrorRef.current = onLoadError;
    onWebGLUnavailableRef.current = onWebGLUnavailable;
  }, [onLoadError, onReady, onWebGLUnavailable]);

  useEffect(() => {
    flippingRef.current = flipping;
  }, [flipping]);

  useEffect(() => {
    debugModeRef.current = debugMode;
    if (debugMode) {
      debugRotationRef.current = { ...renderedTiltRef.current };
    } else {
      debugRotationRef.current = { x: 0, y: 0 };
      debugScaleTargetRef.current = 1;
      touchGestureRef.current.active = false;
    }
    resumeRenderRef.current();
  }, [debugMode]);

  useEffect(() => {
    activeRef.current = active;
    if (active) resumeRenderRef.current();
  }, [active]);

  useEffect(() => {
    const targetFlip = flipTurns * Math.PI;

    if (reducedMotion) {
      motionRef.current.flip = targetFlip;
      motionRef.current.lift = 0;
      return;
    }

    const timeline = gsap.timeline();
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

    return () => {
      timeline.kill();
    };
  }, [flipTurns, reducedMotion]);

  useEffect(() => {
    if (!webglUnavailable) return;
    let mounted = true;

    void Promise.all([
      preloadCardImage(CARD_BACK.src, "high"),
      preloadCardImage(frontSrc, "high"),
    ])
      .then(() => {
        if (mounted) onReadyRef.current?.();
      })
      .catch(() => {
        if (mounted) onLoadErrorRef.current?.();
      });

    return () => {
      mounted = false;
    };
  }, [frontSrc, webglUnavailable]);

  useEffect(() => {
    const button = buttonRef.current;
    if (!button) return;

    const resetPointer = () => {
      pointerTargetRef.current = { x: 0, y: 0 };
      pointerInfluenceRef.current = 0;
      touchGestureRef.current.active = false;
      button.style.setProperty("--three-shadow-x", "0px");
      button.style.setProperty("--three-shadow-y", "13px");
    };

    if (reducedMotion || debugMode) {
      resetPointer();
      return;
    }

    const handlePointerMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse" || touchGestureRef.current.active) {
        return;
      }

      const bounds = button.getBoundingClientRect();
      const halfWidth = bounds.width / 2;
      const halfHeight = bounds.height / 2;
      const deltaX = event.clientX - (bounds.left + halfWidth);
      const deltaY = event.clientY - (bounds.top + halfHeight);
      const outsideX = Math.max(Math.abs(deltaX) - halfWidth, 0);
      const outsideY = Math.max(Math.abs(deltaY) - halfHeight, 0);
      const outsideDistance = Math.hypot(outsideX, outsideY);
      const releaseDistance = MathUtils.clamp(
        bounds.width * POINTER_RELEASE_RATIO,
        POINTER_RELEASE_MIN,
        POINTER_RELEASE_MAX,
      );
      const influence =
        1 -
        MathUtils.smoothstep(
          outsideDistance,
          releaseDistance * 0.18,
          releaseDistance,
        );
      const x =
        MathUtils.clamp(deltaX / halfWidth, -1, 1) * influence;
      const y =
        MathUtils.clamp(deltaY / halfHeight, -1, 1) * influence;

      pointerTargetRef.current = { x, y };
      pointerInfluenceRef.current = influence;
      button.style.setProperty("--three-shadow-x", `${x * -13}px`);
      button.style.setProperty("--three-shadow-y", `${13 + y * 7}px`);
    };

    const handlePointerOut = (event: PointerEvent) => {
      if (event.pointerType === "mouse" && event.relatedTarget === null) {
        resetPointer();
      }
    };

    window.addEventListener("pointermove", handlePointerMove, { passive: true });
    window.addEventListener("pointerout", handlePointerOut, { passive: true });
    window.addEventListener("blur", resetPointer);

    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerout", handlePointerOut);
      window.removeEventListener("blur", resetPointer);
    };
  }, [debugMode, reducedMotion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = canvas?.parentElement;
    if (!canvas || !container) return;

    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      requestAnimationFrame(() => {
        setWebglUnavailable(true);
        onWebGLUnavailableRef.current?.();
      });
      return;
    }
    renderer.setClearAlpha(0);
    renderer.setPixelRatio(
      Math.min(Math.max(window.devicePixelRatio, 1.5), 2),
    );
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = NeutralToneMapping;
    renderer.toneMappingExposure = LIGHTING.exposure;
    rendererRef.current = renderer;

    const scene = new Scene();
    const camera = new PerspectiveCamera(36, 941 / 1672, 0.1, 20);
    // 画布比交互卡片稍大，镜头按同一比例后退：正视尺寸不变，翻转抬起时
    // 则有真实的画布余量，不会让模型边缘撞到 WebGL viewport。
    camera.position.set(0, 0, CAMERA_DISTANCE * CANVAS_HEIGHT_SCALE);

    const card = new Group();
    scene.add(card);

    const bodyGeometry = createBodyGeometry();
    const capMaterial = new MeshPhysicalMaterial({
      color: "#191a18",
      roughness: 0.66,
      metalness: 0.08,
    });
    const goldEdgeMaterial = new MeshPhysicalMaterial({
      color: "#b58435",
      emissive: "#3a2107",
      emissiveIntensity: 0.22,
      roughness: 0.46,
      metalness: 0.52,
      clearcoat: 0.18,
      clearcoatRoughness: 0.58,
    });
    card.add(new Mesh(bodyGeometry, [capMaterial, goldEdgeMaterial]));

    const faceGeometry = createFaceGeometry();
    const frontMaterial = new MeshPhysicalMaterial({
      // 纹理首帧尚未上传到 GPU 时保持暗色实体，不让默认白材质闪现。
      color: "#111718",
      emissive: "#000000",
      emissiveIntensity: FACE_MATERIAL.emissiveIntensity,
      roughness: FACE_MATERIAL.roughness,
      metalness: 0.01,
      clearcoat: FACE_MATERIAL.clearcoat,
      clearcoatRoughness: FACE_MATERIAL.clearcoatRoughness,
    });

    // 深度图未到位（或加载失败）时用 1×1 占位，着色器照常编译；此时 uIntensity
    // 为 0，resolveDepthSurface 直接返回原 UV，等于没有视差。
    const depthPlaceholder = new DataTexture(
      new Uint8Array([128, 128, 0, 255]),
      1,
      1,
    );
    depthPlaceholder.needsUpdate = true;
    const depthUniforms = {
      // 深度图可能已经加载好了（本 effect 因其他依赖变化而重跑），此时直接接回来。
      uOcclusion: { value: depthTextureRef.current ?? (depthPlaceholder as Texture) },
      uPointer: { value: new Vector2() },
      uDepthTexel: { value: new Vector2(1 / CARD_DIMENSIONS.width, 1 / CARD_DIMENSIONS.height) },
      uIntensity: { value: 0 },
    };
    depthUniformsRef.current = depthUniforms;

    frontMaterial.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, depthUniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <map_pars_fragment>",
          `#include <map_pars_fragment>\n${DEPTH_PARALLAX_SHADER}`,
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
    frontMaterial.customProgramCacheKey = () => "presence-card-depth-v1";
    const backReliefTexture = createCardBackReliefTexture(renderer);
    const backMaterial = new MeshPhysicalMaterial({
      // 恢复程序化中央光缝的材质响应；圆环只存在于原始卡背图片中，
      // 不参与高度、粗糙度或金属遮罩。
      color: "#111718",
      emissive: "#d7c9ad",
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
    frontMaterialRef.current = frontMaterial;
    readinessRef.current = {
      back: false,
      frontSrc: null,
      notifiedSrc: null,
    };

    const frontFace = new Mesh(faceGeometry, frontMaterial);
    frontFace.position.z = FACE_OFFSET;
    card.add(frontFace);

    const backFace = new Mesh(faceGeometry, backMaterial);
    backFace.position.z = -FACE_OFFSET;
    backFace.rotation.y = Math.PI;
    card.add(backFace);

    let active = true;
    let backTextureAcquired = true;
    void acquireCardTexture(CARD_BACK.src, renderer)
      .then((texture) => {
        if (!active) return;
        backMaterial.map = texture;
        backMaterial.color.set("#ffffff");
        backMaterial.emissive.set("#ffffff");
        backMaterial.emissiveMap = texture;
        backMaterial.needsUpdate = true;
        readinessRef.current.back = true;
        notifyWhenReady(requestedFrontSrcRef.current);
      })
      .catch(() => {
        if (active) onLoadErrorRef.current?.();
      });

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

    const resize = () => {
      const { width, height } = container.getBoundingClientRect();
      if (!width || !height) return;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    };
    resize();

    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);

    let frameId = 0;
    let frameScheduled = false;
    let previousTime = performance.now();
    let tiltX = 0;
    let tiltY = 0;
    let cardScale = 1;
    let previousDebugMode = debugModeRef.current;
    let deviceTiltWasActive = false;
    let pageVisible = document.visibilityState !== "hidden";
    let inViewport = true;

    const shouldRender = () =>
      active && activeRef.current && pageVisible && inViewport;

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
      const debugging = debugModeRef.current;
      const pointerInteractionWeight = pointerInfluenceRef.current;
      const deviceTilt = deviceTiltRef?.current;
      const deviceTiltActive = Boolean(
        deviceTilt?.active &&
          !reducedMotion &&
          !flippingRef.current &&
          !debugging &&
          pointerInteractionWeight === 0,
      );
      const pointer = deviceTiltActive
        ? deviceTilt ?? pointerTargetRef.current
        : pointerTargetRef.current;
      const interactionWeight = Math.max(
        pointerInteractionWeight,
        deviceTiltActive ? 1 : 0,
      );

      if (deviceTiltActive) {
        buttonRef.current?.style.setProperty(
          "--three-shadow-x",
          `${pointer.x * -13}px`,
        );
        buttonRef.current?.style.setProperty(
          "--three-shadow-y",
          `${13 + pointer.y * 7}px`,
        );
      } else if (deviceTiltWasActive && pointerInteractionWeight === 0) {
        buttonRef.current?.style.setProperty("--three-shadow-x", "0px");
        buttonRef.current?.style.setProperty("--three-shadow-y", "13px");
      }
      deviceTiltWasActive = deviceTiltActive;
      if (previousDebugMode && !debugging) {
        // 将累计的多圈旋转归一到最近等价角度，再平滑回到正常跟手范围。
        tiltX = MathUtils.euclideanModulo(tiltX + Math.PI, Math.PI * 2) - Math.PI;
        tiltY = MathUtils.euclideanModulo(tiltY + Math.PI, Math.PI * 2) - Math.PI;
      }
      previousDebugMode = debugging;
      const idleWeight =
        reducedMotion || flippingRef.current || debugging
          ? 0
          : MathUtils.clamp(1 - interactionWeight, 0, 1);
      const seconds = time / 1000;
      // 两个不同频率的正弦叠加，避免出现可察觉的循环节奏。角度单位为度。
      const idleTiltX =
        (Math.sin(seconds * 0.38) * 0.88 +
          Math.sin(seconds * 0.17 + 0.8) * 0.3) *
        IDLE_TILT_SCALE;
      const idleTiltY =
        (Math.sin(seconds * 0.31 + 1.2) * 1.36 +
          Math.sin(seconds * 0.19) * 0.42) *
        IDLE_TILT_SCALE;
      const idleLift =
        (Math.sin(seconds * 0.52) * 0.013 +
          Math.sin(seconds * 0.23 + 0.6) * 0.006) *
        IDLE_LIFT_SCALE *
        idleWeight;
      const targetX = debugging
        ? debugRotationRef.current.x
        : reducedMotion
          ? 0
          // 指针 y 取屏幕坐标（向下为正）。three 里 rotation.x 为正会把上边缘转向
          // 相机，所以正号才等于「hover 哪边、哪边远离」——与水平轴一致。
          : MathUtils.degToRad(pointer.y * 12 + idleTiltX * idleWeight);
      const targetY = debugging
        ? debugRotationRef.current.y
        : reducedMotion
          ? 0
          : MathUtils.degToRad(pointer.x * 18 + idleTiltY * idleWeight);

      tiltX = MathUtils.damp(tiltX, targetX, 8, delta);
      tiltY = MathUtils.damp(tiltY, targetY, 8, delta);
      cardScale = MathUtils.damp(
        cardScale,
        debugging ? debugScaleTargetRef.current : 1,
        9,
        delta,
      );
      renderedTiltRef.current = { x: tiltX, y: tiltY };

      // 视差指针直接由已阻尼的倾斜角反推，而不是另存一份阻尼值——这样内部视差
      // 与肉眼看到的整卡姿态严格同步，待机浮动和调试模式也自动跟上。
      const depth = depthUniformsRef.current;
      if (depth) {
        // 着色器沿用 /depth-lab 的约定：uPointer 的 y 向上为正，与这里的屏幕坐标
        // 相反，所以取负。漏掉这个负号会让垂直视差整个反向。
        depth.uPointer.value.set(
          MathUtils.clamp(MathUtils.radToDeg(tiltY) / 18, -1, 1),
          MathUtils.clamp(-MathUtils.radToDeg(tiltX) / 12, -1, 1),
        );
        depth.uIntensity.value = MathUtils.damp(
          depth.uIntensity.value,
          depthTargetRef.current,
          4,
          delta,
        );
      }

      card.rotation.x = tiltX;
      card.rotation.y = motionRef.current.flip + tiltY;
      card.scale.setScalar(cardScale);
      card.position.y = motionRef.current.lift * 0.18 + idleLift;
      card.position.z = motionRef.current.lift + idleLift * 0.36;

      renderer.render(scene, camera);
      scheduleFrame();
    };

    const handleVisibility = () => {
      pageVisible = document.visibilityState !== "hidden";
      if (pageVisible) scheduleFrame();
      else stopFrame();
    };

    const intersectionObserver =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(
            ([entry]) => {
              inViewport = entry?.isIntersecting ?? true;
              if (inViewport) scheduleFrame();
              else stopFrame();
            },
            { rootMargin: "120px" },
          );
    intersectionObserver?.observe(container);

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      active = false;
      stopFrame();
      setWebglUnavailable(true);
      onWebGLUnavailableRef.current?.();
    };
    canvas.addEventListener("webglcontextlost", handleContextLost);
    document.addEventListener("visibilitychange", handleVisibility);
    resumeRenderRef.current = scheduleFrame;
    scheduleFrame();

    return () => {
      active = false;
      stopFrame();
      resumeRenderRef.current = () => undefined;
      document.removeEventListener("visibilitychange", handleVisibility);
      canvas.removeEventListener("webglcontextlost", handleContextLost);
      intersectionObserver?.disconnect();
      resizeObserver.disconnect();
      faceGeometry.dispose();
      bodyGeometry.dispose();
      frontMaterial.dispose();
      depthPlaceholder.dispose();
      backMaterial.dispose();
      backReliefTexture?.dispose();
      capMaterial.dispose();
      goldEdgeMaterial.dispose();
      if (backTextureAcquired) {
        releaseCardTexture(CARD_BACK.src);
        backTextureAcquired = false;
      }
      renderer.dispose();
      rendererRef.current = null;
      frontMaterialRef.current = null;
      depthUniformsRef.current = null;
    };
  }, [deviceTiltRef, notifyWhenReady, reducedMotion]);

  useEffect(() => {
    const renderer = rendererRef.current;
    const material = frontMaterialRef.current;
    if (!renderer || !material) return;

    let active = true;
    readinessRef.current.frontSrc = null;
    readinessRef.current.notifiedSrc = null;

    // 新卡尚未准备好时不继续显示上一张正面；外层卡背占位会覆盖到新纹理首帧。
    material.map = null;
    material.emissiveMap = null;
    material.color.set("#111718");
    material.emissive.set("#000000");
    material.needsUpdate = true;

    let textureAcquired = true;
    void acquireCardTexture(frontSrc, renderer)
      .then((texture) => {
        if (!active) return;

        material.map = texture;
        material.color.set("#ffffff");
        material.emissive.set("#ffffff");
        material.emissiveMap = texture;
        material.needsUpdate = true;
        readinessRef.current.frontSrc = frontSrc;
        notifyWhenReady(frontSrc);
      })
      .catch(() => {
        if (active) onLoadErrorRef.current?.();
      });

    return () => {
      active = false;
      if (textureAcquired) {
        releaseCardTexture(frontSrc);
        textureAcquired = false;
      }
    };
  }, [frontSrc, notifyWhenReady, reducedMotion]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer || !depthSrc) return;

    // 换卡时立刻停掉视差：上一张的深度图配新画面会解出错误的遮挡关系。
    depthTargetRef.current = 0;
    depthTextureRef.current = null;
    if (depthUniformsRef.current) depthUniformsRef.current.uIntensity.value = 0;

    let active = true;
    void acquireCardTexture(depthSrc, renderer, { dataTexture: true })
      .then((texture) => {
        if (!active) return;
        depthTextureRef.current = texture;
        if (depthUniformsRef.current) {
          depthUniformsRef.current.uOcclusion.value = texture;
        }
        depthTargetRef.current = 1;
        resumeRenderRef.current();
      })
      // 深度图是纯增强，取不到就维持没有视差的静态卡面，不打扰用户。
      .catch(() => undefined);

    return () => {
      active = false;
      depthTargetRef.current = 0;
      depthTextureRef.current = null;
      releaseCardTexture(depthSrc);
    };
  }, [depthSrc]);

  return (
    <button
      ref={buttonRef}
      type="button"
      className={`three-card-button${flipping ? " is-flipping" : ""}${
        debugMode ? " is-debugging" : ""
      }${
        webglUnavailable ? " is-static-fallback" : ""
      }`}
      aria-label={
        interactionLabel ??
        (frontVisible ? "翻到卡片背面" : "翻到卡片正面")
      }
      aria-pressed={frontVisible}
      aria-disabled={flipping}
      onClick={(event) => {
        const blurAfterClick = lastPointerWasTouchRef.current;
        lastPointerWasTouchRef.current = false;
        if (suppressClickRef.current) {
          suppressClickRef.current = false;
          if (blurAfterClick) event.currentTarget.blur();
          return;
        }
        if (!flipping) onFlip();
        if (blurAfterClick) event.currentTarget.blur();
      }}
      onPointerDown={(event) => {
        lastPointerWasTouchRef.current = event.pointerType !== "mouse";
        if (
          (!debugMode && event.pointerType === "mouse") ||
          (!debugMode && reducedMotion) ||
          flipping
        ) {
          return;
        }

        const bounds = event.currentTarget.getBoundingClientRect();
        const x = MathUtils.clamp(
          (event.clientX - (bounds.left + bounds.width / 2)) /
            (bounds.width / 2),
          -1,
          1,
        );
        const y = MathUtils.clamp(
          (event.clientY - (bounds.top + bounds.height / 2)) /
            (bounds.height / 2),
          -1,
          1,
        );

        event.currentTarget.setPointerCapture(event.pointerId);
        touchGestureRef.current = {
          active: true,
          pointerId: event.pointerId,
          startX: event.clientX,
          startY: event.clientY,
          startRotationX: debugRotationRef.current.x,
          startRotationY: debugRotationRef.current.y,
        };
        suppressClickRef.current = false;
        pointerInfluenceRef.current = debugMode ? 0 : 1;
        if (!debugMode) pointerTargetRef.current = { x, y };
        event.currentTarget.style.setProperty("--three-shadow-x", `${x * -13}px`);
        event.currentTarget.style.setProperty("--three-shadow-y", `${13 + y * 7}px`);
      }}
      onPointerMove={(event) => {
        const gesture = touchGestureRef.current;
        if (
          !gesture.active ||
          gesture.pointerId !== event.pointerId ||
          (!debugMode && event.pointerType === "mouse")
        ) {
          return;
        }

        const bounds = event.currentTarget.getBoundingClientRect();
        const x = MathUtils.clamp(
          (event.clientX - (bounds.left + bounds.width / 2)) /
            (bounds.width / 2),
          -1,
          1,
        );
        const y = MathUtils.clamp(
          (event.clientY - (bounds.top + bounds.height / 2)) /
            (bounds.height / 2),
          -1,
          1,
        );
        const moved = Math.hypot(
          event.clientX - gesture.startX,
          event.clientY - gesture.startY,
        );

        if (moved > 7) suppressClickRef.current = true;
        if (debugMode) {
          debugRotationRef.current = {
            x:
              gesture.startRotationX -
              (event.clientY - gesture.startY) * DEBUG_ROTATION_PER_PIXEL,
            y:
              gesture.startRotationY +
              (event.clientX - gesture.startX) * DEBUG_ROTATION_PER_PIXEL,
          };
          pointerInfluenceRef.current = 0;
          event.currentTarget.style.setProperty("--three-shadow-x", `${x * -13}px`);
          event.currentTarget.style.setProperty("--three-shadow-y", `${13 + y * 7}px`);
          return;
        }
        pointerInfluenceRef.current = 1;
        pointerTargetRef.current = { x, y };
        event.currentTarget.style.setProperty("--three-shadow-x", `${x * -13}px`);
        event.currentTarget.style.setProperty("--three-shadow-y", `${13 + y * 7}px`);
      }}
      onPointerUp={(event) => {
        if (touchGestureRef.current.pointerId !== event.pointerId) return;
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          event.currentTarget.releasePointerCapture(event.pointerId);
        }
        touchGestureRef.current.active = false;
        if (debugMode) {
          pointerInfluenceRef.current = 0;
          if (event.pointerType !== "mouse") event.currentTarget.blur();
          return;
        }
        if (event.pointerType !== "mouse") {
          pointerTargetRef.current = { x: 0, y: 0 };
          pointerInfluenceRef.current = 0;
          event.currentTarget.blur();
          event.currentTarget.style.setProperty("--three-shadow-x", "0px");
          event.currentTarget.style.setProperty("--three-shadow-y", "13px");
        }
      }}
      onPointerCancel={(event) => {
        if (touchGestureRef.current.pointerId !== event.pointerId) return;
        touchGestureRef.current.active = false;
        suppressClickRef.current = false;
        pointerTargetRef.current = { x: 0, y: 0 };
        pointerInfluenceRef.current = 0;
        event.currentTarget.style.setProperty("--three-shadow-x", "0px");
        event.currentTarget.style.setProperty("--three-shadow-y", "13px");
      }}
      onWheel={(event) => {
        if (!debugMode || flipping || webglUnavailable) return;
        event.preventDefault();
        const zoomFactor = Math.exp(-event.deltaY * 0.0014);
        debugScaleTargetRef.current = MathUtils.clamp(
          debugScaleTargetRef.current * zoomFactor,
          DEBUG_SCALE_MIN,
          DEBUG_SCALE_MAX,
        );
        resumeRenderRef.current();
      }}
    >
      <span className="three-card-shadow" aria-hidden="true" />
      <span className="three-canvas" aria-hidden="true">
        <canvas ref={canvasRef} />
      </span>
      {webglUnavailable ? (
        <span className="three-static-fallback" aria-hidden="true">
          <span
            className={`three-static-face is-back${
              frontVisible ? "" : " is-visible"
            }`}
            style={{ backgroundImage: `url(${CARD_BACK.src})` }}
          />
          <span
            className={`three-static-face is-front${
              frontVisible ? " is-visible" : ""
            }`}
            style={{ backgroundImage: `url(${frontSrc})` }}
          />
        </span>
      ) : null}
      <span className="sr-only">{frontAlt}</span>
    </button>
  );
}
