import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ASTRONAUT_APPEARANCES,
  buildAstronautTwinScene,
  disposeObjectTree,
} from './astronautGeometry';
import { statusColorHex, type TwinSignalStatus } from './twinModel';
import { MinimalOrbitalLoader } from '../components/HudMotion';

const _targetColor = new THREE.Color();

function detectWebGlCapabilities(): { supported: boolean; isSoftwareGl: boolean } {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return { supported: false, isSoftwareGl: true };
  }
  const canvas = document.createElement('canvas');
  try {
    const gl =
      canvas.getContext('webgl2', { powerPreference: 'high-performance' }) ||
      canvas.getContext('webgl', { powerPreference: 'high-performance' });
    if (!gl) {
      return { supported: false, isSoftwareGl: true };
    }
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(renderer);
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();
    return { supported: true, isSoftwareGl };
  } catch {
    return { supported: false, isSoftwareGl: true };
  }
}

export interface CrewAstronautCardCanvasProps {
  astronautId: string;
  astronautName: string;
  status: TwinSignalStatus;
  isSelected?: boolean;
  disabled?: boolean;
  onSelect: () => void;
  onWebGLUnavailable: (reason?: string) => void;
}

export const CrewAstronautCardCanvas: React.FC<CrewAstronautCardCanvasProps> = ({
  astronautId,
  astronautName,
  status,
  isSelected = false,
  disabled = false,
  onSelect,
  onWebGLUnavailable,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);

  const statusRef = useRef<TwinSignalStatus>(status);
  statusRef.current = status;
  const isSelectedRef = useRef<boolean>(isSelected);
  isSelectedRef.current = isSelected;
  const disabledRef = useRef<boolean>(disabled);
  disabledRef.current = disabled;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const onWebGLUnavailableRef = useRef(onWebGLUnavailable);
  onWebGLUnavailableRef.current = onWebGLUnavailable;

  const [sceneReady, setSceneReady] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    const mount = mountRef.current;
    if (!container || !mount) return;

    const caps = detectWebGlCapabilities();
    if (!caps.supported) {
      onWebGLUnavailableRef.current('WebGL is unavailable on this device.');
      return;
    }

    const { isSoftwareGl } = caps;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      onWebGLUnavailableRef.current('Unable to initialize WebGL context.');
      return;
    }

    const width = Math.max(container.clientWidth, 200);
    const height = Math.max(container.clientHeight, 240);

    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(0x060910, 1);

    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.outline = 'none';
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x060910, 0.055);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.72;

    // Consistent camera framing & scale across all 4 crew cards (full astronaut visible)
    const camera = new THREE.PerspectiveCamera(32, width / height, 0.1, 30);
    camera.position.set(0.18, 1.18, 3.62);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.92, 0);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.enableZoom = false;
    controls.enablePan = false;
    controls.minPolarAngle = Math.PI * 0.24;
    controls.maxPolarAngle = Math.PI * 0.54;
    controls.rotateSpeed = 0.65;
    controls.update();

    // 3-Point Aerospace Studio Lighting (matching hero twin visual style)
    const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x0b101b, 0.62);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.92);
    keyLight.position.set(2.4, 3.8, 3.2);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(512, 512);
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 10;
      keyLight.shadow.camera.left = -1.4;
      keyLight.shadow.camera.right = 1.4;
      keyLight.shadow.camera.top = 2.2;
      keyLight.shadow.camera.bottom = -0.3;
      keyLight.shadow.bias = -0.0004;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.05);
    rimLight.position.set(-2.6, 2.2, -2.2);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xe0f2fe, 0.58);
    fillLight.position.set(-2.0, 1.45, 2.3);
    scene.add(fillLight);

    const faceFillLight = new THREE.PointLight(0xfff1e6, 0.42, 2.0);
    faceFillLight.position.set(0.18, 1.66, 0.95);
    scene.add(faceFillLight);

    const baseUpLight = new THREE.PointLight(0x38bdf8, 0.52, 3.2);
    baseUpLight.position.set(0, 0.14, 0.35);
    scene.add(baseUpLight);

    const appearance = ASTRONAUT_APPEARANCES[astronautId] ?? ASTRONAUT_APPEARANCES.crew1;
    const rig = buildAstronautTwinScene(isSoftwareGl, {
      liteMode: true,
      appearance,
    });
    // Keep outer sun visor retracted upward so each astronaut's face is clearly visible
    rig.visorPivot.rotation.x = -0.82;
    rig.sunVisorMaterial.opacity = 0.22;
    scene.add(rig.root);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let prefersReducedMotion = motionQuery.matches;
    const handleMotionChange = (e: MediaQueryListEvent) => {
      prefersReducedMotion = e.matches;
    };
    motionQuery.addEventListener('change', handleMotionChange);

    let pointerNormX = 0;
    let pointerNormY = 0;
    let pointerInside = false;
    let pointerDownClientX = 0;
    let pointerDownClientY = 0;
    let isDraggingControls = false;

    const handleControlsStart = () => {
      isDraggingControls = true;
    };
    const handleControlsEnd = () => {
      isDraggingControls = false;
    };
    controls.addEventListener('start', handleControlsStart);
    controls.addEventListener('end', handleControlsEnd);

    const handlePointerMove = (e: PointerEvent) => {
      pointerInside = true;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerNormX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNormY = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownClientX = e.clientX;
      pointerDownClientY = e.clientY;
    };

    const handlePointerUp = (e: PointerEvent) => {
      const moved = Math.hypot(e.clientX - pointerDownClientX, e.clientY - pointerDownClientY);
      if (moved < 6 && !disabledRef.current) {
        onSelectRef.current();
      }
    };

    const handlePointerLeave = () => {
      pointerInside = false;
    };

    renderer.domElement.style.cursor = disabled ? 'not-allowed' : 'pointer';
    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);
    renderer.domElement.addEventListener('pointerleave', handlePointerLeave);

    const handleContextLost = (evt: Event) => {
      evt.preventDefault();
      onWebGLUnavailableRef.current('WebGL rendering context lost.');
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    let viewportW = width;
    let viewportH = height;
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(Math.floor(entry.contentRect.width), 160);
      const h = Math.max(Math.floor(entry.contentRect.height), 180);
      if (w === viewportW && h === viewportH) return;
      viewportW = w;
      viewportH = h;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    resizeObserver.observe(container);

    let isVisible = true;
    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          isVisible = entry.isIntersecting;
        }
      },
      { threshold: 0.05 }
    );
    intersectionObserver.observe(container);

    // Software-WebGL fence pacing helper (keeps multi-canvas cards responsive under software GL)
    const gl2 = isSoftwareGl ? (renderer.getContext() as WebGL2RenderingContext) : null;
    const isWebGl2 =
      typeof WebGL2RenderingContext !== 'undefined' && gl2 instanceof WebGL2RenderingContext;
    let disposed = false;
    let rafId = 0;
    let timeoutId = 0;

    const afterDraw = (next: () => void) => {
      if (disposed) return;
      if (isSoftwareGl && isWebGl2 && gl2) {
        const sync = gl2.fenceSync(gl2.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (!sync) {
          timeoutId = window.setTimeout(next, 140);
          return;
        }
        gl2.flush();
        const poll = () => {
          if (disposed) {
            gl2.deleteSync(sync);
            return;
          }
          const st = gl2.clientWaitSync(sync, 0, 0);
          if (st === gl2.TIMEOUT_EXPIRED) {
            timeoutId = window.setTimeout(poll, 10);
          } else {
            gl2.deleteSync(sync);
            timeoutId = window.setTimeout(next, 140);
          }
        };
        timeoutId = window.setTimeout(poll, 10);
      } else {
        rafId = window.requestAnimationFrame(next);
      }
    };

    let prevMs = performance.now();
    let elapsed = appearance.phaseOffset;
    let firstFrameDrawn = false;

    const tick = () => {
      if (disposed) return;
      const nowMs = performance.now();
      const dt = Math.min((nowMs - prevMs) / 1000, 0.1);
      prevMs = nowMs;

      if (!isVisible && firstFrameDrawn) {
        afterDraw(tick);
        return;
      }

      elapsed += dt;
      const motionAllowed = !prefersReducedMotion;

      if (motionAllowed) {
        const breath = Math.sin(elapsed * 1.35) * 0.5 + 0.5;
        rig.astronautGroup.position.y = Math.sin(elapsed * 1.05) * 0.007;
        rig.chestBreathingGroup.scale.set(
          1 + breath * 0.011,
          1 + breath * 0.004,
          1 + breath * 0.016
        );
      } else {
        rig.astronautGroup.position.y = 0;
        rig.chestBreathingGroup.scale.set(1, 1, 1);
      }

      const targetYaw =
        pointerInside && motionAllowed && !isDraggingControls ? pointerNormX * 0.14 : 0;
      const targetHeadPitch =
        pointerInside && motionAllowed && !isDraggingControls ? -pointerNormY * 0.08 : 0;
      rig.headGroup.rotation.y = THREE.MathUtils.damp(rig.headGroup.rotation.y, targetYaw, 4.5, dt);
      rig.headGroup.rotation.x = THREE.MathUtils.damp(
        rig.headGroup.rotation.x,
        targetHeadPitch,
        4.5,
        dt
      );
      rig.upperTorsoGroup.rotation.y = THREE.MathUtils.damp(
        rig.upperTorsoGroup.rotation.y,
        targetYaw * 0.3,
        3.5,
        dt
      );

      const hex = statusColorHex(statusRef.current);
      _targetColor.setHex(hex);
      rig.holoBaseRing.material.color.lerp(_targetColor, Math.min(1, dt * 6));
      rig.holoBaseRing.material.opacity = THREE.MathUtils.damp(
        rig.holoBaseRing.material.opacity,
        pointerInside || isSelectedRef.current ? 0.95 : 0.68,
        6,
        dt
      );
      rig.chestScreenMaterial.emissive.lerp(_targetColor, Math.min(1, dt * 5));

      controls.update();
      renderer.render(scene, camera);

      if (!firstFrameDrawn) {
        firstFrameDrawn = true;
        setSceneReady(true);
      }

      afterDraw(tick);
    };

    afterDraw(tick);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timeoutId);
      intersectionObserver.disconnect();
      resizeObserver.disconnect();
      motionQuery.removeEventListener('change', handleMotionChange);
      controls.removeEventListener('start', handleControlsStart);
      controls.removeEventListener('end', handleControlsEnd);
      controls.dispose();

      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('pointerleave', handlePointerLeave);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);

      disposeObjectTree(rig.root);
      envTarget.dispose();
      pmremGenerator.dispose();
      renderer.dispose();

      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, [astronautId, disabled]);

  return (
    <div
      ref={containerRef}
      className="relative w-full h-[240px] sm:h-[256px] xl:h-[264px] select-none overflow-hidden bg-[#060910]"
    >
      <div
        ref={mountRef}
        className="absolute inset-0"
        aria-label={`Interactive 3D astronaut model for ${astronautName}`}
      />
      <div
        className={`pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-[#060910] transition-opacity duration-300 ${
          sceneReady ? 'opacity-0' : 'opacity-100'
        }`}
        aria-hidden={sceneReady}
      >
        <MinimalOrbitalLoader label="Loading 3D…" size="sm" />
      </div>
    </div>
  );
};

export default CrewAstronautCardCanvas;
