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

// 方案 C 把一部分环境光的能量挪给主光：环境光越平均，深度浮雕越看不出来。
const DEPTH_LIGHTING = {
  exposure: 1.2,
  ambient: 0.88,
  hemisphere: 0.58,
  directional: 0.42,
  spotIntensity: 66,
  spotAngle: 0.42,
  spotPenumbra: 0.7,
} as const;

// 主光在卡面 UV 上的方向（由 fixedLight 的世界坐标换算，用于浮雕投影）。
const KEY_LIGHT_UV = new Vector2(-1.65 / CARD_WIDTH, 2.05 / CARD_HEIGHT).normalize();

export type PresentationMode = "current" | "clarity" | "depth-light";
export type SharedPointer = { x: number; y: number; active: boolean };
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

  // map_fragment 解出的卡面深度，后面的法线与打光阶段直接复用。
  vec2 gDepthUv = vec2(0.5);
  float gDepthHeight = 0.5;

  float protectedArtworkMask(vec2 uv) {
    float side = smoothstep(0.055, 0.115, uv.x) *
      smoothstep(0.055, 0.115, 1.0 - uv.x);
    float top = smoothstep(0.04, 0.095, 1.0 - uv.y);
    float title = smoothstep(0.18, 0.275, uv.y);
    return side * top * title;
  }

  float shapeDepth(vec4 depthData) {
    float foregroundTransition = smoothstep(0.018, 0.16, depthData.b - depthData.r);
    float solveDepth = mix(depthData.r, depthData.b, foregroundTransition * 0.72);
    return smoothstep(0.07, 0.93, solveDepth);
  }

  float depthHeightAt(vec2 uv) {
    return shapeDepth(
      texture2D(uOcclusion, clamp(uv, vec2(0.002), vec2(0.998)))
    );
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
    vec4 depthData = texture2D(uOcclusion, candidateUv);
    float shapedDepth = shapeDepth(depthData);
    vec2 projectedUv = candidateUv +
      uPointer * (shapedDepth - 0.48) * 0.029 * uIntensity *
      protectedArtworkMask(candidateUv);
    float projectionError = length((projectedUv - baseUv) / uDepthTexel);
    float edgeRisk = smoothstep(0.035, 0.2, depthData.a);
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
    vec2 projectedUv = depthSearchProjection(uv);
    gDepthUv = projectedUv;
    gDepthHeight = depthHeightAt(projectedUv);
    return projectedUv;
  }
`;

// 方案 C：让同一张深度图既驱动视差，也驱动法线浮雕、投影和明暗分层。
const depthLightShader = /* glsl */ `
  uniform float uDepthLight;
  uniform float uDepthRelief;
  uniform vec2 uKeyLightUv;

  // 视差用的保护遮罩边缘很紧（防止边框被拉花），但同样的硬边用在打光上
  // 会在印刷边框内侧留下一圈亮环，所以打光单独用一条更长的过渡带。
  float depthLightMask(vec2 uv) {
    float side = smoothstep(0.045, 0.26, uv.x) *
      smoothstep(0.045, 0.26, 1.0 - uv.x);
    float top = smoothstep(0.03, 0.17, 1.0 - uv.y);
    float title = smoothstep(0.16, 0.34, uv.y);
    return side * top * title;
  }

  // 深度梯度当作高度场梯度；轮廓断层处收敛，避免剪影边缘炸出硬边。
  vec2 depthReliefGradient(vec2 uv) {
    vec2 radius = uDepthTexel * 2.6;
    float left = depthHeightAt(uv - vec2(radius.x, 0.0));
    float right = depthHeightAt(uv + vec2(radius.x, 0.0));
    float down = depthHeightAt(uv - vec2(0.0, radius.y));
    float up = depthHeightAt(uv + vec2(0.0, radius.y));
    float silhouette = smoothstep(0.03, 0.24, texture2D(uOcclusion, uv).a);
    return vec2(right - left, up - down) * 0.5 * mix(1.0, 0.24, silhouette);
  }

  // 朝主光方向步进高度场，前景层挡住后景层就落影；拖动时光向跟着扫过去。
  float depthCastShadow(vec2 uv, float height) {
    vec2 lightUv = normalize(uKeyLightUv + uPointer * vec2(0.9, 0.6));
    float occlusion = 0.0;

    for (int index = 1; index <= 12; index++) {
      float travel = float(index) * (0.055 / 12.0);
      float sampled = depthHeightAt(uv + lightUv * travel);
      occlusion = max(
        occlusion,
        smoothstep(0.0, 0.085, sampled - (height + travel * 2.2))
      );
    }

    return occlusion;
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
  depthLight = 0,
  depthRelief = 0,
  presentationMode,
  pointerRef,
}: {
  frontSrc: string;
  occlusionSrc: string;
  alt: string;
  intensity: number;
  depthLight?: number;
  depthRelief?: number;
  presentationMode: PresentationMode;
  pointerRef: RefObject<SharedPointer>;
}) {
  const clarityMode = presentationMode === "clarity";
  const depthLightMode = presentationMode === "depth-light";
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gestureRef = useRef<PointerGesture>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
  });
  const suppressClickRef = useRef(false);
  const intensityRef = useRef(intensity);
  const depthLightRef = useRef(depthLight);
  const depthReliefRef = useRef(depthRelief);
  const motionRef = useRef({ flip: 0, lift: 0 });
  const initializedFlipRef = useRef(false);
  const [flipTurns, setFlipTurns] = useState(0);
  const [flipping, setFlipping] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    intensityRef.current = intensity;
    depthLightRef.current = depthLight;
    depthReliefRef.current = depthRelief;
  }, [depthLight, depthRelief, intensity]);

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
      const failureFrame = requestAnimationFrame(() => setFailed(true));
      return () => cancelAnimationFrame(failureFrame);
    }

    renderer.setClearAlpha(0);
    renderer.setPixelRatio(
      Math.min(Math.max(window.devicePixelRatio || 1, 1.5), 2),
    );
    const lighting = depthLightMode ? DEPTH_LIGHTING : LIGHTING;
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = NeutralToneMapping;
    renderer.toneMappingExposure = lighting.exposure;

    const scene = new Scene();
    const camera = new PerspectiveCamera(36, CARD_ASPECT, 0.1, 20);
    camera.position.set(0, 0, CAMERA_DISTANCE * CANVAS_HEIGHT_SCALE);
    const card = new Group();
    scene.add(card);

    scene.add(new AmbientLight("#f5f8f5", lighting.ambient));
    scene.add(
      new HemisphereLight("#edf7f6", "#303838", lighting.hemisphere),
    );
    const fixedLight = new SpotLight(
      "#fffdf7",
      lighting.spotIntensity,
      9,
      lighting.spotAngle,
      lighting.spotPenumbra,
      2,
    );
    fixedLight.position.set(-1.65, 2.05, 3.45);
    scene.add(fixedLight, fixedLight.target);
    const neutralFill = new DirectionalLight(
      "#e7f0ed",
      lighting.directional,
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
    const depthLightAmount = { value: depthLightRef.current };
    const depthReliefAmount = { value: depthReliefRef.current };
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
      parallaxPointer.set(currentX, currentY);
      parallaxIntensity.value = intensityRef.current;
      depthLightAmount.value = depthLightRef.current;
      depthReliefAmount.value = depthReliefRef.current;
      card.rotation.x = MathUtils.degToRad(currentY * (clarityMode ? -5 : -12));
      card.rotation.y =
        motionRef.current.flip +
        MathUtils.degToRad(currentX * (clarityMode ? 8 : 18));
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
        frontMaterial = new MeshPhysicalMaterial({
          color: "#ffffff",
          map: imageTexture,
          emissive: clarityMode ? "#ffffff" : "#000000",
          emissiveMap: clarityMode ? imageTexture : null,
          emissiveIntensity: clarityMode ? 0.24 : 0,
          roughness: clarityMode ? 0.82 : 0.7,
          metalness: 0.01,
          clearcoat: clarityMode ? 0.06 : 0.12,
          clearcoatRoughness: clarityMode ? 0.82 : 0.68,
          // 只为拿到 three 的 perturbNormalArb 与 TBN；实际梯度由深度图现算。
          bumpMap: depthLightMode ? occlusionTexture : null,
          bumpScale: 0,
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

          if (!depthLightMode) return;

          shader.uniforms.uDepthLight = depthLightAmount;
          shader.uniforms.uDepthRelief = depthReliefAmount;
          shader.uniforms.uKeyLightUv = { value: KEY_LIGHT_UV };
          shader.fragmentShader = shader.fragmentShader
            .replace(
              "#include <bumpmap_pars_fragment>",
              `#include <bumpmap_pars_fragment>\n${depthLightShader}`,
            )
            .replace(
              "#include <normal_fragment_maps>",
              `
                normal = perturbNormalArb(
                  -vViewPosition,
                  normal,
                  depthReliefGradient(gDepthUv) *
                    (uDepthRelief * depthLightMask(gDepthUv)),
                  faceDirection
                );
              `,
            )
            .replace(
              "#include <lights_fragment_end>",
              `
                #include <lights_fragment_end>
                float depthLift = (gDepthHeight - 0.5) * 2.0;
                float depthWeight = uDepthLight * depthLightMask(gDepthUv);
                float depthShadowFactor = 1.0 -
                  depthCastShadow(gDepthUv, gDepthHeight) * 0.68 * depthWeight;
                // 明暗分层刻意留浅：画面本身已经画好了光，浮雕和投影负责立体感，
                // 这里只做一点前后景的空气透视，不去改画面原有的明度关系。
                reflectedLight.directDiffuse *=
                  (1.0 + depthLift * 0.32 * depthWeight) * depthShadowFactor;
                reflectedLight.directSpecular *=
                  (1.0 + depthLift * 0.55 * depthWeight) * depthShadowFactor;
                reflectedLight.indirectDiffuse *=
                  (1.0 + depthLift * 0.22 * depthWeight) *
                  mix(1.0, depthShadowFactor, 0.35);
                reflectedLight.indirectSpecular *=
                  1.0 + depthLift * 0.24 * depthWeight;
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
          if (mounted) setReady(true);
        });
        scheduleFrame();
      })
      .catch(() => {
        if (mounted) setFailed(true);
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
  }, [
    clarityMode,
    depthLightMode,
    frontSrc,
    occlusionSrc,
    pointerRef,
    presentationMode,
  ]);

  const updatePointer = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const pointer = normalizedPointer(event);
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
      pointerRef.current.active = false;
      event.currentTarget.style.setProperty("--depth-shadow-x", "0px");
      event.currentTarget.style.setProperty("--depth-shadow-y", "13px");
      event.currentTarget.blur();
    }
  };

  return (
    <button
      type="button"
      className={`${styles.cardStage}${flipping ? ` ${styles.flipping}` : ""}`}
      aria-label={`拖动查看${alt}的${
        clarityMode ? "视差优先" : depthLightMode ? "深度感光" : "当前完整"
      }深度卡片，轻触翻面`}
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
          pointerRef.current.active = false;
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
