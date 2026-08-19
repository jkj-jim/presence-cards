"use client";

import { CARD_BACK } from "@/content/cards";
import { gsap } from "gsap";
import {
  AmbientLight,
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
  WebGLRenderer,
} from "three";
import { useEffect, useRef } from "react";

const CARD_WIDTH = 1.54;
const CARD_HEIGHT = 2.74;
const CARD_DEPTH = 0.005;
const CARD_RADIUS = 0.072;
const FACE_OFFSET = CARD_DEPTH / 2 + 0.002;
const POINTER_RELEASE_MIN = 96;
const POINTER_RELEASE_MAX = 180;
const POINTER_RELEASE_RATIO = 0.52;

type PointerTarget = { x: number; y: number };
type TouchGesture = {
  active: boolean;
  pointerId: number;
  startX: number;
  startY: number;
};

const LIGHTING = {
  exposure: 1.18,
  faceEmission: 0.1,
  ambient: 1.34,
  hemisphere: 0.84,
  directional: 0.48,
  spotIntensity: 46,
  spotAngle: 0.28,
  spotPenumbra: 0.48,
} as const;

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

function prepareTexture(texture: Texture, renderer: WebGLRenderer) {
  texture.colorSpace = SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
  texture.needsUpdate = true;
  return texture;
}

export function ThreeCard({
  frontSrc,
  frontAlt,
  frontVisible,
  flipTurns,
  flipping,
  reducedMotion,
  onFlip,
  interactionLabel,
}: {
  frontSrc: string;
  frontAlt: string;
  frontVisible: boolean;
  flipTurns: number;
  flipping: boolean;
  reducedMotion: boolean;
  onFlip: () => void;
  interactionLabel?: string;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointerTargetRef = useRef<PointerTarget>({ x: 0, y: 0 });
  const pointerInfluenceRef = useRef(0);
  const touchGestureRef = useRef<TouchGesture>({
    active: false,
    pointerId: -1,
    startX: 0,
    startY: 0,
  });
  const suppressClickRef = useRef(false);
  const lastPointerWasTouchRef = useRef(false);
  const flippingRef = useRef(flipping);
  const motionRef = useRef({ flip: flipTurns * Math.PI, lift: 0 });
  const frontMaterialRef = useRef<MeshPhysicalMaterial | null>(null);
  const frontTextureRef = useRef<Texture | null>(null);
  const rendererRef = useRef<WebGLRenderer | null>(null);

  useEffect(() => {
    flippingRef.current = flipping;
  }, [flipping]);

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

    return () => timeline.kill();
  }, [flipTurns, reducedMotion]);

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

    if (reducedMotion) {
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
  }, [reducedMotion]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = canvas?.parentElement;
    if (!canvas || !container) return;

    const renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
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
    camera.position.set(0, 0, 4.55);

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
      color: "#ffffff",
      emissive: "#000000",
      emissiveIntensity: LIGHTING.faceEmission,
      roughness: 0.7,
      metalness: 0.01,
      clearcoat: 0.12,
      clearcoatRoughness: 0.68,
    });
    const backMaterial = frontMaterial.clone();
    frontMaterialRef.current = frontMaterial;

    const frontFace = new Mesh(faceGeometry, frontMaterial);
    frontFace.position.z = FACE_OFFSET;
    card.add(frontFace);

    const backFace = new Mesh(faceGeometry, backMaterial);
    backFace.position.z = -FACE_OFFSET;
    backFace.rotation.y = Math.PI;
    card.add(backFace);

    const textureLoader = new TextureLoader();
    const backTexture = textureLoader.load(
      CARD_BACK.src,
      (texture) => {
        prepareTexture(texture, renderer);
        backMaterial.map = texture;
        backMaterial.emissive.set("#ffffff");
        backMaterial.emissiveMap = texture;
        backMaterial.needsUpdate = true;
      },
    );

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
    let previousTime = performance.now();
    let tiltX = 0;
    let tiltY = 0;

    const render = (time: number) => {
      const delta = Math.min(0.05, Math.max(0.001, (time - previousTime) / 1000));
      previousTime = time;
      const pointer = pointerTargetRef.current;
      const interactionWeight = pointerInfluenceRef.current;
      const idleWeight =
        reducedMotion || flippingRef.current
          ? 0
          : MathUtils.clamp(1 - interactionWeight, 0, 1);
      const seconds = time / 1000;
      const idleTiltX =
        Math.sin(seconds * 0.38) * 0.55 +
        Math.sin(seconds * 0.17 + 0.8) * 0.18;
      const idleTiltY =
        Math.sin(seconds * 0.31 + 1.2) * 0.92 +
        Math.sin(seconds * 0.19) * 0.24;
      const idleLift =
        (Math.sin(seconds * 0.52) * 0.008 +
          Math.sin(seconds * 0.23 + 0.6) * 0.004) *
        idleWeight;
      const targetX = reducedMotion
        ? 0
        : MathUtils.degToRad(pointer.y * -12 + idleTiltX * idleWeight);
      const targetY = reducedMotion
        ? 0
        : MathUtils.degToRad(pointer.x * 18 + idleTiltY * idleWeight);

      tiltX = MathUtils.damp(tiltX, targetX, 8, delta);
      tiltY = MathUtils.damp(tiltY, targetY, 8, delta);
      card.rotation.x = tiltX;
      card.rotation.y = motionRef.current.flip + tiltY;
      card.position.y = motionRef.current.lift * 0.18 + idleLift;
      card.position.z = motionRef.current.lift + idleLift * 0.36;

      renderer.render(scene, camera);
      frameId = requestAnimationFrame(render);
    };
    frameId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(frameId);
      resizeObserver.disconnect();
      frontTextureRef.current?.dispose();
      backTexture.dispose();
      faceGeometry.dispose();
      bodyGeometry.dispose();
      frontMaterial.dispose();
      backMaterial.dispose();
      capMaterial.dispose();
      goldEdgeMaterial.dispose();
      renderer.dispose();
      rendererRef.current = null;
      frontMaterialRef.current = null;
    };
  }, [reducedMotion]);

  useEffect(() => {
    const renderer = rendererRef.current;
    const material = frontMaterialRef.current;
    if (!renderer || !material) return;

    let active = true;
    const nextTexture = new TextureLoader().load(frontSrc, (texture) => {
      if (!active) {
        texture.dispose();
        return;
      }

      prepareTexture(texture, renderer);
      frontTextureRef.current?.dispose();
      frontTextureRef.current = texture;
      material.map = texture;
      material.emissive.set("#ffffff");
      material.emissiveMap = texture;
      material.needsUpdate = true;
    });

    return () => {
      active = false;
      if (frontTextureRef.current !== nextTexture) nextTexture.dispose();
    };
  }, [frontSrc, reducedMotion]);

  return (
    <button
      ref={buttonRef}
      type="button"
      className={`three-card-button${flipping ? " is-flipping" : ""}`}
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
          event.pointerType === "mouse" ||
          reducedMotion ||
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
        };
        suppressClickRef.current = false;
        pointerInfluenceRef.current = 1;
        pointerTargetRef.current = { x, y };
        event.currentTarget.style.setProperty("--three-shadow-x", `${x * -13}px`);
        event.currentTarget.style.setProperty("--three-shadow-y", `${13 + y * 7}px`);
      }}
      onPointerMove={(event) => {
        const gesture = touchGestureRef.current;
        if (
          event.pointerType === "mouse" ||
          !gesture.active ||
          gesture.pointerId !== event.pointerId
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
        pointerInfluenceRef.current = 1;
        pointerTargetRef.current = { x, y };
        event.currentTarget.style.setProperty("--three-shadow-x", `${x * -13}px`);
        event.currentTarget.style.setProperty("--three-shadow-y", `${13 + y * 7}px`);
      }}
      onPointerUp={(event) => {
        if (
          event.pointerType !== "mouse" &&
          touchGestureRef.current.pointerId === event.pointerId
        ) {
          if (event.currentTarget.hasPointerCapture(event.pointerId)) {
            event.currentTarget.releasePointerCapture(event.pointerId);
          }
          touchGestureRef.current.active = false;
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
    >
      <span className="three-card-shadow" aria-hidden="true" />
      <span className="three-canvas" aria-hidden="true">
        <canvas ref={canvasRef} />
      </span>
      <span className="sr-only">{frontAlt}</span>
    </button>
  );
}
