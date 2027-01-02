//projects/project1/page.tsx
"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

// ─── Camera Views ─────────────────────────────────────────────────────────────
const TARGET = new THREE.Vector3(0, 2, 0);

// 180° total horizontal turning range (±90° left and right from the view's target)
const MAX_LOOK_YAW = Math.PI / 2;

const VIEWS = {
  front: { // Seating
    position: new THREE.Vector3(-3.0, 23.5, -15.0),
    target: new THREE.Vector3(2.3, 21.3, -16.0),
  },
  back: { // Pergola
   position: new THREE.Vector3(6.87, 29.39, 4.79),
  target: new THREE.Vector3(6.47, 29.16, 4.98),
  },
  elevation: {
   position: new THREE.Vector3(-0.39, 24.72, 24.62),
  target: new THREE.Vector3(-0.55, 21.90, 2.22),
  },
  overview: {
    position: new THREE.Vector3(13.11, 31.25, 14.76),
  target: new THREE.Vector3(-9.14, 13.17, 3.74),
  },
};

type ViewKey = keyof typeof VIEWS;

// ─── Per-View Orbit Constraints ─────────────────────────────────────────────
const VIEW_CONSTRAINTS = {
  elevation: {
    minDistance: 1.0,
    maxDistance: 15.0,
    minAzimuthAngle: -Math.PI / 2,
    maxAzimuthAngle: Math.PI / 2,
    minPolarAngle: 0.25,
    maxPolarAngle: Math.PI / 2.2,
  },
  front: {
    minDistance: 1.0,
    maxDistance: 15.0,
    minAzimuthAngle: 2.31 - Math.PI / 3,
    maxAzimuthAngle: 2.31 + Math.PI / 3,
    minPolarAngle: 0.25,
    maxPolarAngle: Math.PI / 2.2,
  },
  back: {
    minDistance: 0.5,
    maxDistance: 10.0,
    minAzimuthAngle: 0.71 - Math.PI / 3,
    maxAzimuthAngle: 0.71 + Math.PI / 3,
    minPolarAngle: 0.10,
    maxPolarAngle: Math.PI / 2.1,
  },
  overview: {
    minDistance: 2.0,
    maxDistance: 120.0,
    minAzimuthAngle: -Infinity,
    maxAzimuthAngle: Infinity,
    minPolarAngle: 0.0,
    maxPolarAngle: Math.PI / 2.08,
  },
} as const;

function easeInOutCubic(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

const TRANSITION_DURATION = 1.2;

function applyLimits(controls: OrbitControls, v: ViewKey) {
  const constraints = VIEW_CONSTRAINTS[v];
  controls.minDistance = constraints.minDistance;
  controls.maxDistance = constraints.maxDistance;
  controls.minAzimuthAngle = constraints.minAzimuthAngle;
  controls.maxAzimuthAngle = constraints.maxAzimuthAngle;
  controls.minPolarAngle = constraints.minPolarAngle;
  controls.maxPolarAngle = constraints.maxPolarAngle;
  controls.enableZoom = true;
}

// ─── UI-only labels (do not affect 3D) ────────────────────────────────────────
const ANGLE_LABELS: Record<ViewKey, string> = {
  elevation: "Elevation",
  front: "Seating Area",
  back: "Walking Area",
  overview: "Overview",
};

const VIEW_ORDER: ViewKey[] = ["elevation", "front", "back", "overview"];

// ─── Page ─────────────────────────────────────────────────────────────────────
export default function Project1() {
  const [view, setView] = useState<ViewKey>("elevation");
  const [showInfo, setShowInfo] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const mountRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const frameRef = useRef<number>(0);
  const clockRef = useRef(new THREE.Clock());
  const invalidateRef = useRef<(() => void) | null>(null);

  const animating = useRef(false);
  const elapsed = useRef(0);
  const fromPos = useRef(new THREE.Vector3());
  const destPos = useRef(new THREE.Vector3());
  const prevView = useRef<ViewKey | null>(null);
  const fromView = useRef<ViewKey | null>(null);
  const fromQuat = useRef(new THREE.Quaternion());
  const destQuat = useRef(new THREE.Quaternion());
  const fromTarget = useRef(new THREE.Vector3());
  const destTarget = useRef(new THREE.Vector3());

  const viewRef = useRef<ViewKey>("elevation");
  const lookBaseQuaternion = useRef(new THREE.Quaternion());
  const lookYaw = useRef(0);
  const lookPointer = useRef<{ id: number; x: number } | null>(null);

  useEffect(() => {
    viewRef.current = view;
  }, [view]);

  // ──────────── THREE.JS SETUP — CALIBRATOR-MATCHED MATERIAL PIPELINE ────────────
  useEffect(() => {
    if (!mountRef.current) return;

    const container = mountRef.current;
    let disposed = false;
    let framePending = false;
    let model: THREE.Group | null = null;

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
      stencil: false,
    });

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.display = "block";
    renderer.domElement.style.touchAction = "none";
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    // Calibrator uses 0.9. This slightly higher value keeps the main page bright.
renderer.toneMappingExposure = 0.85;   // was 0.95    renderer.shadowMap.enabled = false;
    renderer.sortObjects = true;

    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    // Keep the original warm sky/background presentation.
    const sky = new Sky();
    sky.scale.setScalar(5_000);
    scene.add(sky);

    const skyUniforms = sky.material.uniforms;
    skyUniforms["turbidity"].value = 5.5;
    skyUniforms["rayleigh"].value = 1.8;
    skyUniforms["mieCoefficient"].value = 0.006;
    skyUniforms["mieDirectionalG"].value = 0.90;

    const sun = new THREE.Vector3();
    sun.setFromSphericalCoords(
      1,
      THREE.MathUtils.degToRad(52),
      THREE.MathUtils.degToRad(218)
    );
    skyUniforms["sunPosition"].value.copy(sun);

    scene.fog = new THREE.FogExp2(0xd4c4a0, 0.0018);

    // Add image-based lighting, which the calibration page gets from Drei's
    // Environment preset. A visible procedural Sky alone does not illuminate
    // MeshStandardMaterial / MeshPhysicalMaterial surfaces.
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    pmremGenerator.compileEquirectangularShader();
    const roomEnvironment = new RoomEnvironment();
    const environmentTarget = pmremGenerator.fromScene(roomEnvironment, 0.04);
    scene.environment = environmentTarget.texture;
    scene.environmentIntensity = 0.3;

    // Keep the decorative cloud layer, but make it static. Updating its texture
    // offset every frame forced continuous rendering even when the camera was idle.
    const cloudCanvas = document.createElement("canvas");
    cloudCanvas.width = 1024;
    cloudCanvas.height = 512;
    const cloudContext = cloudCanvas.getContext("2d");

    if (cloudContext) {
      const drawPuff = (
        x: number,
        y: number,
        rx: number,
        ry: number,
        opacity: number
      ) => {
        const gradient = cloudContext.createRadialGradient(x, y, 0, x, y, rx);
        gradient.addColorStop(0, `rgba(255,253,248,${opacity})`);
        gradient.addColorStop(0.3, `rgba(255,248,235,${opacity * 0.7})`);
        gradient.addColorStop(0.65, `rgba(248,238,220,${opacity * 0.28})`);
        gradient.addColorStop(1, "rgba(255,255,255,0)");
        cloudContext.beginPath();
        cloudContext.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
        cloudContext.fillStyle = gradient;
        cloudContext.fill();
      };

      const cloudDefs: [number, number, number, number, number][] = [
        [75, 90, 105, 45, 0.62],
        [190, 75, 90, 38, 0.52],
        [320, 100, 130, 52, 0.60],
        [470, 70, 110, 44, 0.55],
        [620, 95, 130, 50, 0.60],
        [790, 75, 115, 45, 0.50],
        [960, 105, 100, 42, 0.52],
        [150, 190, 100, 30, 0.28],
        [400, 185, 120, 32, 0.30],
        [690, 195, 115, 30, 0.26],
        [900, 185, 90, 28, 0.24],
      ];
      cloudDefs.forEach((definition) => drawPuff(...definition));
    }

    const cloudTexture = new THREE.CanvasTexture(cloudCanvas);
    cloudTexture.colorSpace = THREE.SRGBColorSpace;
    cloudTexture.wrapS = THREE.RepeatWrapping;
    cloudTexture.wrapT = THREE.RepeatWrapping;
    cloudTexture.repeat.set(2, 1);

    const cloudMaterial = new THREE.MeshBasicMaterial({
      map: cloudTexture,
      transparent: true,
      opacity: 0.6,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });

    const cloudMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(3000, 1200),
      cloudMaterial
    );
    cloudMesh.rotation.x = -Math.PI / 2;
    cloudMesh.position.set(0, 300, 0);
    scene.add(cloudMesh);

    // Sun glow is retained as a lightweight billboard.
    const glowCanvas = document.createElement("canvas");
    glowCanvas.width = 256;
    glowCanvas.height = 256;
    const glowContext = glowCanvas.getContext("2d");

    if (glowContext) {
      const glowGradient = glowContext.createRadialGradient(128, 128, 0, 128, 128, 128);
      glowGradient.addColorStop(0, "rgba(255,235,160,1)");
      glowGradient.addColorStop(0.12, "rgba(255,195,90,0.65)");
      glowGradient.addColorStop(0.35, "rgba(255,140,40,0.22)");
      glowGradient.addColorStop(0.65, "rgba(255,100,20,0.06)");
      glowGradient.addColorStop(1, "rgba(255,80,0,0)");
      glowContext.fillStyle = glowGradient;
      glowContext.fillRect(0, 0, 256, 256);
    }

    const glowTexture = new THREE.CanvasTexture(glowCanvas);
    glowTexture.colorSpace = THREE.SRGBColorSpace;

    const glowMaterial = new THREE.MeshBasicMaterial({
      map: glowTexture,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
      toneMapped: false,
    });

    const glowMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(100, 100),
      glowMaterial
    );
    glowMesh.position.copy(sun.clone().multiplyScalar(9500));
    glowMesh.lookAt(0, 0, 0);
    scene.add(glowMesh);

    const groundMaterial = new THREE.MeshStandardMaterial({
      color: 0xc2a882,
      roughness: 0.9,
      metalness: 0.02,
    });

    const groundMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2000, 2000),
      groundMaterial
    );
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.y = -0.05;
    scene.add(groundMesh);

    const camera = new THREE.PerspectiveCamera(60, width / height, 0.1, 500);
    camera.position.copy(VIEWS.elevation.position);
    camera.lookAt(VIEWS.elevation.target);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.rotateSpeed = 0.55;
    controls.zoomSpeed = 0.8;
    controls.panSpeed = 0.7;
    controls.target.copy(VIEWS.elevation.target);
    controls.mouseButtons = {
      LEFT: THREE.MOUSE.ROTATE,
      MIDDLE: THREE.MOUSE.PAN,
      RIGHT: THREE.MOUSE.PAN,
    };
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
   controls.enabled = false;
controlsRef.current = controls;
prevView.current = "elevation";
camera.lookAt(VIEWS.elevation.target); // add this line
lookBaseQuaternion.current.copy(camera.quaternion);
lookYaw.current = 0;
    // Lighting is deliberately close to the calibration page:
    // ambient + directional key + hemisphere + low-strength environment.
    scene.add(new THREE.AmbientLight(0xffeedd, 0.35));   // was 1.0


    const keyLight = new THREE.DirectionalLight(0xffe0a0, 2.0);   // was 2.5
    keyLight.position.copy(sun.clone().multiplyScalar(60));
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x90b8e0, 0.45);
    fillLight.position.set(-12, 14, 10);
    scene.add(fillLight);

   const hemisphereLight = new THREE.HemisphereLight(
  0x9ec8ff,
  0x5a8040,
  0.4            // was 0.55
);
    scene.add(hemisphereLight);

    const draco = new DRACOLoader();
    draco.setDecoderPath(
      "https://www.gstatic.com/draco/versioned/decoders/1.5.7/"
    );
    draco.setWorkerLimit(2);

    const loader = new GLTFLoader();
    loader.setDRACOLoader(draco);

    // Reusable math objects for fixed-view horizontal look
    const worldUp = new THREE.Vector3(0, 1, 0);
    const yawQuat = new THREE.Quaternion();
    const lookDirection = new THREE.Vector3();

    // Render on demand: idle pages stop rendering; controls damping and
    // camera transitions request the next frame only when needed.
    let lastFrameTime = performance.now();

    const scheduleRender = () => {
      if (disposed || framePending) return;
      framePending = true;
      frameRef.current = requestAnimationFrame(renderFrame);
    };

    const renderFrame = () => {
      framePending = false;
      if (disposed) return;

      const now = performance.now();
      const delta = Math.min((now - lastFrameTime) / 1000, 0.05);
      lastFrameTime = now;

      const currentView = viewRef.current;

      if (prevView.current !== currentView) {
        fromView.current = prevView.current;
        fromPos.current.copy(camera.position);
        fromQuat.current.copy(camera.quaternion);
        fromTarget.current.copy(controls.target);

        destPos.current.copy(VIEWS[currentView].position);
        destTarget.current.copy(VIEWS[currentView].target);

        const destinationCamera = camera.clone();
        destinationCamera.position.copy(destPos.current);
        destinationCamera.lookAt(destTarget.current);
        destQuat.current.copy(destinationCamera.quaternion);

        prevView.current = currentView;
        elapsed.current = 0;
        animating.current = true;
        lookPointer.current = null;
        controls.enabled = false;
        if (currentView === "overview") {
          applyLimits(controls, currentView);
        }
      }

      if (animating.current) {
        elapsed.current = Math.min(
          elapsed.current + delta,
          TRANSITION_DURATION
        );

        const raw = elapsed.current / TRANSITION_DURATION;
        const eased = easeInOutCubic(raw);

        camera.position.lerpVectors(fromPos.current, destPos.current, eased);
        controls.target.lerpVectors(
          fromTarget.current,
          destTarget.current,
          eased
        );
        camera.quaternion.slerpQuaternions(
          fromQuat.current,
          destQuat.current,
          eased
        );

        if (raw >= 1) {
          camera.position.copy(destPos.current);
          controls.target.copy(destTarget.current);
          camera.lookAt(destTarget.current);
          animating.current = false;

          if (currentView === "overview") {
            applyLimits(controls, "overview");
            controls.enabled = true;
            controls.update();
          } else {
            // Elevation, Seating Area, and Pergola are fixed camera stations:
            // horizontal left/right rotation only within a 180° arc.
            controls.enabled = false;
            lookBaseQuaternion.current.copy(camera.quaternion);
            lookYaw.current = 0;
            lookDirection.set(0, 0, -1).applyQuaternion(camera.quaternion);
            controls.target
              .copy(camera.position)
              .add(lookDirection.multiplyScalar(5));
          }
        }
      } else if (currentView === "overview") {
        // Overview retains normal orbit, pan and zoom controls.
        const controlsChanged = controls.update();
        if (controlsChanged) scheduleRender();
      }

      glowMesh.quaternion.copy(camera.quaternion);
      renderer.render(scene, camera);

      if (animating.current) scheduleRender();
    };

    const invalidate = () => scheduleRender();
    invalidateRef.current = invalidate;
    controls.addEventListener("change", invalidate);

    // Fixed-position horizontal-only look controls for all non-overview views
    // (Elevation, Seating Area, Pergola View): left/right within 180° (±90°).
    const canvas = renderer.domElement;
    const handleLookPointerDown = (event: PointerEvent) => {
      if (
        viewRef.current === "overview" ||
        animating.current ||
        lookPointer.current
      ) {
        return;
      }
      lookPointer.current = {
        id: event.pointerId,
        x: event.clientX,
      };
      canvas.setPointerCapture(event.pointerId);
    };

    const handleLookPointerMove = (event: PointerEvent) => {
      const pointer = lookPointer.current;
      if (
        !pointer ||
        pointer.id !== event.pointerId ||
        animating.current ||
        viewRef.current === "overview"
      ) {
        return;
      }

      const dx = event.clientX - pointer.x;
      pointer.x = event.clientX;

      lookYaw.current = THREE.MathUtils.clamp(
        lookYaw.current - dx * 0.004,
        -MAX_LOOK_YAW,
        MAX_LOOK_YAW
      );

      // Pre-multiply around world Y so turning left/right keeps the horizon level.
      yawQuat.setFromAxisAngle(worldUp, lookYaw.current);
      camera.quaternion.copy(yawQuat).multiply(lookBaseQuaternion.current);

      // Keep OrbitControls' target aligned with the gaze direction for smooth transitions.
      lookDirection.set(0, 0, -1).applyQuaternion(camera.quaternion);
      controls.target
        .copy(camera.position)
        .add(lookDirection.multiplyScalar(5));
      scheduleRender();
    };

    const handleLookPointerUp = (event: PointerEvent) => {
      if (lookPointer.current?.id !== event.pointerId) return;
      lookPointer.current = null;
      if (canvas.hasPointerCapture(event.pointerId)) {
        canvas.releasePointerCapture(event.pointerId);
      }
    };

    canvas.addEventListener("pointerdown", handleLookPointerDown);
    canvas.addEventListener("pointermove", handleLookPointerMove);
    canvas.addEventListener("pointerup", handleLookPointerUp);
    canvas.addEventListener("pointercancel", handleLookPointerUp);

    loader.load(
      "/models/newer-models/final-terrace-claude2.glb",
      (gltf) => {
        if (disposed) {
          gltf.scene.traverse((object) => {
            const mesh = object as THREE.Mesh;
            if (mesh.isMesh) mesh.geometry.dispose();
          });
          return;
        }

        model = gltf.scene;

        // Keep the existing 40-unit normalisation because your current camera
        // presets were authored for this project-page coordinate system.
        model.scale.set(1, 1, 1);
        model.position.set(0, 0, 0);
        model.rotation.set(0, 0, 0);
        model.updateMatrixWorld(true);

        const bounds = new THREE.Box3().setFromObject(model);
        const center = bounds.getCenter(new THREE.Vector3());
        const size = bounds.getSize(new THREE.Vector3());
        const largestDimension = Math.max(size.x, size.y, size.z) || 1;
        const scale = 40 / largestDimension;

        model.scale.setScalar(scale);
        model.position.set(
          -center.x * scale,
          -bounds.min.y * scale,
          -center.z * scale
        );

        model.traverse((object) => {
          const mesh = object as THREE.Mesh;
          if (!mesh.isMesh) return;

          mesh.castShadow = false;
          mesh.receiveShadow = false;
          mesh.frustumCulled = true;

          const materials = Array.isArray(mesh.material)
            ? mesh.material
            : [mesh.material];

          materials.forEach((material) => {
  if (material instanceof THREE.MeshStandardMaterial) {
    // leaves, wood and tiles are not metal
    if (material.metalness === 1 && !material.metalnessMap) {
      material.metalness = 0;
    }

    // these two leaf materials are darkened twice (dark texture × dark tint)
    if (material.name === "BUXX" || material.name === "*3") {
      material.color.set(0xffffff);
    }

    if (material.map) material.map.colorSpace = THREE.SRGBColorSpace;
    if (material.emissiveMap) material.emissiveMap.colorSpace = THREE.SRGBColorSpace;
  }
});
        });

        scene.add(model);
        model.updateMatrixWorld(true);
        setIsLoading(false);
        scheduleRender();
      },
      undefined,
      (loadError) => {
        console.error("[Terrace Garden] GLB load failed:", loadError);
        setError("Failed to load model");
        setIsLoading(false);
      }
    );

    const resizeObserver = new ResizeObserver(() => {
      if (disposed) return;

      const nextWidth = Math.max(container.clientWidth, 1);
      const nextHeight = Math.max(container.clientHeight, 1);

      camera.aspect = nextWidth / nextHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(nextWidth, nextHeight, false);
      scheduleRender();
    });
    resizeObserver.observe(container);

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        lastFrameTime = performance.now();
        scheduleRender();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    scheduleRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameRef.current);
      resizeObserver.disconnect();
      document.removeEventListener(
        "visibilitychange",
        handleVisibilityChange
      );

      controls.removeEventListener("change", invalidate);
      canvas.removeEventListener("pointerdown", handleLookPointerDown);
      canvas.removeEventListener("pointermove", handleLookPointerMove);
      canvas.removeEventListener("pointerup", handleLookPointerUp);
      canvas.removeEventListener("pointercancel", handleLookPointerUp);
      controls.dispose();
      draco.dispose();

      invalidateRef.current = null;

      const disposedGeometries = new Set<THREE.BufferGeometry>();
      const disposedMaterials = new Set<THREE.Material>();
      const disposedTextures = new Set<THREE.Texture>();

      scene.traverse((object) => {
  const mesh = object as THREE.Mesh;
  if (!mesh.isMesh) return;

  // add these three lines here
  if ((mesh as THREE.InstancedMesh).isInstancedMesh) {
    (mesh as THREE.InstancedMesh).dispose();
  }

  if (
    mesh.geometry &&
    !disposedGeometries.has(mesh.geometry)
  ) {
          disposedGeometries.add(mesh.geometry);
          mesh.geometry.dispose();
        }

        const materials = Array.isArray(mesh.material)
          ? mesh.material
          : mesh.material
            ? [mesh.material]
            : [];

        materials.forEach((material) => {
          if (disposedMaterials.has(material)) return;
          disposedMaterials.add(material);

          Object.values(material).forEach((value) => {
            if (
              value instanceof THREE.Texture &&
              !disposedTextures.has(value)
            ) {
              disposedTextures.add(value);
              value.dispose();
            }
          });

          material.dispose();
        });
      });

      environmentTarget.dispose();
      pmremGenerator.dispose();

      renderer.dispose();

      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }

      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
    };
  }, []);

  // Keep the camera preset state in sync and request a frame only when needed.
  useEffect(() => {
    viewRef.current = view;
    invalidateRef.current?.();
  }, [view]);

  // ──────────── DREAMWALK UI ONLY (JSX + inline CSS) ────────────
  return (
    <>
      <style>{`
        :root {
          --glass-opacity: 0.85;
          --glass-blur: 24px;
        }

- { margin: 0; padding: 0; box-sizing: border-box; }

        body {
          font-family: 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          background: #e8ecef;
          color: #111;
          -webkit-touch-callout: none;
          -webkit-user-select: none;
          -khtml-user-select: none;
          -moz-user-select: none;
          -ms-user-select: none;
          user-select: none;
          overflow: hidden;
        }

        .info-card p, .info-card h2 {
          -webkit-user-select: text;
          user-select: text;
        }

        .fullscreen-wrapper {
          position: fixed;
          top: 0; left: 0; right: 0; bottom: 0;
          overflow: hidden;
        }

        .canvas-container {
          position: absolute;
          inset: 0;
          z-index: 1;
        }

        .loading-screen {
          position: fixed;
          inset: 0;
          background: #e8ecef;
          z-index: 999;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          transition: opacity 0.5s ease, visibility 0.5s ease;
        }
        .loading-screen.hidden { opacity: 0; visibility: hidden; }

        .loading-text {
          font-size: 1.5rem;
          font-weight: 800;
          letter-spacing: -0.5px;
          margin-bottom: 24px;
          color: #111;
        }

        .progress-container {
          width: 300px;
          height: 8px;
          background: rgba(0,0,0,0.1);
          border-radius: 10px;
          overflow: hidden;
          margin-bottom: 12px;
        }

        .progress-bar {
          height: 100%;
          background: #111;
          transition: width 0.3s ease;
        }

        .progress-percent {
          font-size: 0.85rem;
          color: #555;
          font-weight: 600;
          font-variant-numeric: tabular-nums;
        }

        .ui-layer {
          position: absolute;
          inset: 0;
          z-index: 10;
          pointer-events: none;
          display: flex;
          flex-direction: column;
          padding: 120px 0 140px 0;
          opacity: 0;
          transition: opacity 1s ease 0.3s;
        }
        .ui-layer.visible { opacity: 1; }

        .interactive { pointer-events: auto; }

        .header-area {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          width: 100%;
        }

        .header-left {
          position: relative;
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          margin-left: 60px;
        }

        .back-link {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          text-decoration: none;
          color: #333;
          font-size: 0.85rem;
          font-weight: 700;
          letter-spacing: 1px;
          text-transform: uppercase;
          margin-bottom: 12px;
          transition: color 0.2s ease;
        }
        .back-link:hover { color: #000; }

        .project-title {
          font-size: 2.75rem;
          font-weight: 800;
          letter-spacing: -1px;
          color: #111;
          line-height: 1.1;
        }

        .project-subtitle {
          font-size: 1.05rem;
          color: #444;
          font-weight: 500;
          margin-top: 6px;
        }

        .info-card {
          position: absolute;
          top: calc(100% + 12px);
          left: 0;
          background: rgba(255, 255, 255, var(--glass-opacity));
          backdrop-filter: blur(var(--glass-blur));
          -webkit-backdrop-filter: blur(var(--glass-blur));
          border: 1px solid rgba(255, 255, 255, 0.6);
          border-radius: 24px;
          padding: clamp(20px, 3vh, 36px);
          width: 100%;
          max-width: clamp(320px, 35vw, 460px);
          height: fit-content;
          max-height: calc(100vh - 280px);
          overflow-y: auto;
          box-shadow: 0 24px 48px rgba(0, 0, 0, 0.08), 0 4px 12px rgba(0,0,0,0.04);
          opacity: 0;
          transform: translateY(-14px) scale(0.98);
          pointer-events: none;
          transition: opacity 0.3s ease, transform 0.3s cubic-bezier(0.32, 0.72, 0, 1);
          z-index: 35;
        }
        .info-card.open {
          opacity: 1;
          transform: translateY(0) scale(1);
          pointer-events: auto;
        }

        .info-card::-webkit-scrollbar { width: 4px; }
        .info-card::-webkit-scrollbar-track {
          background: rgba(255, 255, 255, 0.1);
          border-radius: 10px;
          margin-block: 24px;
        }
        .info-card::-webkit-scrollbar-thumb {
          background: rgba(17, 17, 17, 0.25);
          border-radius: 10px;
        }
        .info-card::-webkit-scrollbar-thumb:hover {
          background: rgba(17, 17, 17, 0.6);
        }

        .mobile-card-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          margin-bottom: clamp(12px, 2vh, 18px);
        }
        .mobile-card-header h2 {
          font-size: clamp(1.1rem, 2vh, 1.25rem);
          font-weight: 800;
          color: #111;
          letter-spacing: -0.5px;
          margin: 0;
        }

        .info-card p {
          font-size: clamp(0.85rem, 1.5vh, 1rem);
          line-height: 1.6;
          color: #333;
          margin-bottom: clamp(10px, 1.5vh, 16px);
          font-weight: 400;
        }
        .info-card p:last-child { margin-bottom: 0; }

        .view-panel {
          position: fixed;
          left: 50%;
          bottom: max(28px, env(safe-area-inset-bottom));
          transform: translateX(-50%);
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 9px;
          border-radius: 100px;
          background: rgba(255, 255, 255, 0.78);
          backdrop-filter: blur(22px);
          -webkit-backdrop-filter: blur(22px);
          border: 1px solid rgba(255, 255, 255, 0.55);
          box-shadow: 0 12px 32px rgba(0, 0, 0, 0.12);
          z-index: 30;
          max-width: calc(100vw - 32px);
        }
        .view-panel-title { display: none; }
        .view-panel-list {
          display: flex;
          flex-direction: row;
          align-items: center;
          justify-content: center;
          gap: 8px;
        }
        .view-circle-btn {
          position: relative;
          display: flex;
          align-items: center;
          justify-content: center;
          min-height: 46px;
          min-width: 46px;
          padding: 0 16px;
          gap: 8px;
          border-radius: 100px;
          border: 1px solid rgba(255, 255, 255, 0.65);
          background: rgba(255, 255, 255, 0.9);
          color: #222;
          cursor: pointer;
          box-shadow: 0 4px 12px rgba(0, 0, 0, 0.07);
          transition: background 0.2s ease, color 0.2s ease, transform 0.2s ease, border-color 0.2s ease;
          font: inherit;
          font-size: 0.82rem;
          font-weight: 700;
          white-space: nowrap;
        }
        .view-circle-btn svg { width: 18px; height: 18px; flex: 0 0 auto; }
        .view-circle-btn:hover,
        .view-circle-btn:focus-visible,
        .view-circle-btn.selected {
          background: #111;
          color: #fff;
          border-color: #111;
        }
        .view-circle-label { display: inline; }

        .mobile-info-btn {
          display: flex;
          align-items: center;
          gap: 6px;
          background: rgba(255, 255, 255, 0.9);
          backdrop-filter: blur(12px);
          -webkit-backdrop-filter: blur(12px);
          border: 1px solid rgba(255, 255, 255, 0.5);
          padding: 12px 20px;
          border-radius: 100px;
          font-family: inherit;
          font-weight: 700;
          font-size: 0.85rem;
          color: #111;
          box-shadow: 0 4px 12px rgba(0,0,0,0.1);
          cursor: pointer;
          transition: background 0.2s ease;
          margin-top: 18px;
        }
        .mobile-info-btn:hover { background: rgba(255, 255, 255, 1); }

        .close-btn {
          display: flex;
          align-items: center;
          justify-content: center;
          width: 32px;
          height: 32px;
          border-radius: 50%;
          border: none;
          background: #f3f4f6;
          color: #111;
          font-size: 1.2rem;
          cursor: pointer;
          flex-shrink: 0;
        }

        .mobile-overlay {
          display: block;
          position: fixed;
          inset: 0;
          background: rgba(0,0,0,0.22);
          z-index: 90;
          opacity: 0;
          visibility: hidden;
          pointer-events: none;
          transition: opacity 0.3s ease, visibility 0.3s ease;
        }
        .mobile-overlay.open {
          opacity: 1;
          visibility: visible;
          pointer-events: auto;
        }

        @media (max-width: 1024px) {
          .ui-layer { padding: 112px 0 120px 0; }
          .header-left { margin-left: 30px; }
          .project-title { font-size: 2.2rem; }
        }

        @media (max-width: 768px) {
          .ui-layer { padding: 96px 0 20px 0; justify-content: space-between; }
          .header-left { margin-left: 20px; }
          .project-title { font-size: 1.8rem; }
          .project-subtitle { font-size: 0.9rem; }
          .header-area { position: relative; gap: 12px; }

          .view-panel {
            bottom: max(14px, env(safe-area-inset-bottom));
            width: calc(100vw - 24px);
            max-width: 420px;
            padding: 6px;
            border-radius: 26px;
            overflow: hidden;
          }
          .view-panel-list {
            display: grid;
            grid-template-columns: repeat(4, minmax(0, 1fr));
            width: 100%;
            gap: 4px;
          }
          .view-circle-btn {
            flex-direction: column;
            min-height: 52px;
            min-width: 0;
            padding: 7px 4px;
            gap: 4px;
            border-radius: 20px;
            font-size: 0.68rem;
            line-height: 1.15;
            white-space: normal;
            text-align: center;
          }
          .view-circle-icon {
            display: flex;
            align-items: center;
            justify-content: center;
          }
          .view-circle-btn svg { width: 17px; height: 17px; }

          .mobile-info-btn {
            position: static;
            margin-top: 16px;
            padding: 10px 18px;
            font-size: 0.85rem;
          }

          .info-card {
            position: fixed;
            left: 0;
            right: 0;
            bottom: 0;
            z-index: 100;
            width: 100%;
            max-width: none;
            max-height: 82dvh;
            margin: 0;
            overflow-y: auto;
            border-radius: 28px 28px 0 0;
            padding: 28px 22px max(28px, env(safe-area-inset-bottom));
            background: rgba(255, 255, 255, 0.98);
            opacity: 0;
            visibility: hidden;
            pointer-events: none;
            transform: translateY(100%);
            transition: transform 0.4s cubic-bezier(0.32, 0.72, 0, 1), opacity 0.3s ease, visibility 0.3s ease;
          }
          .info-card.open {
            opacity: 1;
            visibility: visible;
            pointer-events: auto;
            transform: translateY(0);
          }
        }
      `}</style>

      <div className={`loading-screen ${!isLoading ? "hidden" : ""}`}>
        <div className="loading-text">Preparing Models</div>
        <div className="progress-container">
          <div className="progress-bar" style={{ width: "100%" }} />
        </div>
        <div className="progress-percent">Loading 3D Assets...</div>
      </div>

      {error && (
        <div className="error-message" style={{
          position: "fixed", zIndex: 1000, top: "50%", left: "50%",
          transform: "translate(-50%, -50%)", background: "#ff4444",
          color: "#fff", padding: "20px 40px", borderRadius: "8px"
        }}>
          ⚠️ {error}
        </div>
      )}

      <div className="fullscreen-wrapper">
        <div className="canvas-container" ref={mountRef} />

        <div className={`ui-layer ${!isLoading ? "visible" : ""}`}>
          <div className="header-area">
            <div className="header-left interactive">
              <Link href="https://www.sksgroups.net/projects" className="back-link">
                <span>←</span> Back
              </Link>
              <h1 className="project-title">Terrace Garden</h1>
              <div className="project-subtitle">
                SKS Groups — Residential Renovation
              </div>

              <button
                type="button"
                className="mobile-info-btn interactive"
                onClick={() => setShowInfo(true)}
              >
                View Details
              </button>

              <div
                className={`mobile-overlay interactive ${showInfo ? "open" : ""}`}
                onClick={() => setShowInfo(false)}
              />

              <div className={`info-card interactive ${showInfo ? "open" : ""}`}>
                <div className="mobile-card-header">
                  <h2>Overview</h2>
                  <button
                    className="close-btn interactive"
                    onClick={() => setShowInfo(false)}
                  >
                    ✕
                  </button>
                </div>
                <p>
                  A carefully executed expansion of a commercial building in
                  Sowcarpet, addressing structural limitations with lightweight
                  materials and efficient design.
                </p>
                <p>
                  The project integrates new floors and a refined terrace garden
                  to enhance both functionality and long-term durability.
                </p>
              </div>
            </div>

            <div className="view-panel interactive">
              <div className="view-panel-title">Choose a View</div>
              <div className="view-panel-list">
                {VIEW_ORDER.map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    className={`view-circle-btn ${view === mode ? "selected" : ""}`}
                    onClick={() => setView(mode)}
                    aria-label={ANGLE_LABELS[mode]}
                  >
                    <span className="view-circle-icon">
                      {mode === "elevation" && (
                        <svg viewBox="0 0 24 24" fill="none">
                          <path
                            d="M4 20h16M6 20V7l6-3 6 3v13M10 11h4M10 15h4"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      )}
                      {mode === "front" && (
                        <svg viewBox="0 0 24 24" fill="none">
                          <circle cx="12" cy="12" r="3" fill="currentColor" />
                          <path d="M12 3v4M12 17v4M3 12h4M17 12h4"
                            stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                        </svg>
                      )}
                      {mode === "back" && (
                        <svg viewBox="0 0 24 24" fill="none">
                          <path d="M4 8.5 12 4l8 4.5v7L12 20l-8-4.5v-7Z"
                            stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
                          <path d="M4 8.5 12 13l8-4.5"
                            stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
                          <path d="M12 13v7" stroke="currentColor" strokeWidth="1.8" />
                        </svg>
                      )}
                      {mode === "overview" && (
                        <svg viewBox="0 0 24 24" fill="none">
                          <rect x="3" y="3" width="7" height="7" rx="1.4"
                            stroke="currentColor" strokeWidth="1.8" />
                          <rect x="14" y="3" width="7" height="7" rx="1.4"
                            stroke="currentColor" strokeWidth="1.8" />
                          <rect x="3" y="14" width="7" height="7" rx="1.4"
                            stroke="currentColor" strokeWidth="1.8" />
                          <rect x="14" y="14" width="7" height="7" rx="1.4"
                            stroke="currentColor" strokeWidth="1.8" />
                        </svg>
                      )}
                    </span>
                    <span className="view-circle-label">{ANGLE_LABELS[mode]}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}