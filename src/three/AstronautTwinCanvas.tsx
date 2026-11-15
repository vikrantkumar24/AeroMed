import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import {
  ASTRONAUT_APPEARANCES,
  buildAstronautTwinScene,
  disposeObjectTree,
  type AstronautTwinRig,
} from './astronautGeometry';
import {
  TWIN_CATEGORIES,
  TWIN_METRIC_ORDER,
  statusColorHex,
  type TwinCategoryId,
  type TwinFocusView,
  type TwinMetricKey,
  type TwinSignalStatus,
  type TwinTelemetrySnapshot,
} from './twinModel';
import { MinimalOrbitalLoader } from '../components/HudMotion';

// Pre-allocated math scratchpads (zero GC inside animation loop)
const _worldPos = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _targetCamPos = new THREE.Vector3();
const _targetLookAt = new THREE.Vector3();
const _targetColor = new THREE.Color();

interface ProjectedCallout {
  sx: number;
  sy: number;
  chipX: number;
  chipY: number;
  anchorLeftSide: boolean;
  opacity: string;
  lineEl: SVGLineElement;
  dotEl: SVGCircleElement;
  chipEl: HTMLButtonElement;
}

const _leftCallouts: ProjectedCallout[] = [];
const _rightCallouts: ProjectedCallout[] = [];

function resolveVerticalCollisions(
  items: ProjectedCallout[],
  minY: number,
  maxY: number,
  minGap: number
): void {
  const n = items.length;
  if (n === 0) return;
  items.sort((a, b) => a.chipY - b.chipY);
  items[0].chipY = Math.max(minY, Math.min(maxY, items[0].chipY));
  for (let i = 1; i < n; i++) {
    if (items[i].chipY < items[i - 1].chipY + minGap) {
      items[i].chipY = items[i - 1].chipY + minGap;
    }
  }
  items[n - 1].chipY = Math.min(maxY, items[n - 1].chipY);
  for (let i = n - 2; i >= 0; i--) {
    if (items[i].chipY > items[i + 1].chipY - minGap) {
      items[i].chipY = items[i + 1].chipY - minGap;
    }
  }
  items[0].chipY = Math.max(minY, items[0].chipY);
  for (let i = 1; i < n; i++) {
    items[i].chipY = Math.min(maxY, Math.max(items[i].chipY, items[i - 1].chipY + minGap));
  }
}

interface CameraPreset {
  pos: [number, number, number];
  target: [number, number, number];
}

const CAMERA_PRESETS: Record<TwinFocusView, CameraPreset> = {
  overall: { pos: [0.3, 1.28, 3.62], target: [0, 0.94, 0] },
  cardiovascular: { pos: [0.22, 1.32, 2.15], target: [0, 1.26, 0.06] },
  sleep: { pos: [-0.14, 1.7, 1.85], target: [0, 1.62, 0.04] },
  activity: { pos: [0.42, 1.06, 2.6], target: [0, 0.88, 0.02] },
  temperature: { pos: [-0.98, 1.15, 2.05], target: [-0.24, 0.96, 0.06] },
  bone: { pos: [0.44, 0.94, 2.68], target: [0, 0.74, 0.02] },
  immune: { pos: [-0.46, 1.24, 2.45], target: [-0.06, 1.1, 0.05] },
};

const CATEGORY_CALLOUT_PREF: Record<TwinCategoryId, { side: 'left' | 'right'; dy: number }> = {
  sleep: { side: 'left', dy: -22 },
  cardiovascular: { side: 'right', dy: -8 },
  immune: { side: 'left', dy: 8 },
  bone: { side: 'right', dy: 24 },
};

function categoryStatusFromSnapshot(
  snap: TwinTelemetrySnapshot,
  catId: TwinCategoryId
): TwinSignalStatus {
  if (catId === 'cardiovascular') {
    const s1 = snap.indicators.resting_hr.status;
    const s2 = snap.indicators.hrv_rmssd.status;
    if (s1 === 'elevated' || s2 === 'elevated') return 'elevated';
    if (s1 === 'watch' || s2 === 'watch') return 'watch';
    if (s1 === 'missing' && s2 === 'missing') return 'missing';
    return 'nominal';
  }
  if (catId === 'sleep') {
    const s1 = snap.indicators.sleep_duration.status;
    const s2 = snap.indicators.sleep_timing.status;
    if (s1 === 'elevated' || s2 === 'elevated') return 'elevated';
    if (s1 === 'watch' || s2 === 'watch') return 'watch';
    if (s1 === 'missing' && s2 === 'missing') return 'missing';
    return 'nominal';
  }
  if (catId === 'bone') {
    return snap.indicators.activity.status;
  }
  const statuses = [
    snap.indicators.resting_hr.status,
    snap.indicators.hrv_rmssd.status,
    snap.indicators.sleep_duration.status,
    snap.indicators.skin_temp_dev.status,
  ];
  if (statuses.filter((s) => s === 'elevated').length >= 2) return 'elevated';
  if (statuses.some((s) => s === 'elevated' || s === 'watch')) return 'watch';
  if (statuses.every((s) => s === 'missing')) return 'missing';
  return 'nominal';
}

const HERO_OVERALL_PRESET: CameraPreset = {
  pos: [0.18, 1.24, 3.88],
  target: [0, 0.92, 0],
};

// Lateral badge placement around silhouette so labels never cover the suit
const CALLOUT_SIDE_PREF: Record<TwinMetricKey, { side: 'left' | 'right'; dy: number }> = {
  sleep_timing: { side: 'left', dy: -22 },
  sleep_duration: { side: 'right', dy: -22 },
  hrv_rmssd: { side: 'left', dy: 0 },
  resting_hr: { side: 'right', dy: 0 },
  skin_temp_dev: { side: 'left', dy: 14 },
  activity: { side: 'right', dy: 18 },
};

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

export interface TwinSafeInsets {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
}

export interface AstronautTwinCanvasProps {
  snapshot: TwinTelemetrySnapshot;
  selectedMetric: TwinMetricKey;
  focusView: TwinFocusView;
  activeCategory?: TwinCategoryId | null;
  hotspotMode?: 'metrics' | 'categories';
  visualizationMode?: 'mission' | 'anatomy';
  visorOpen?: boolean;
  simpleMode: boolean;
  resetCameraSignal: number;
  variant?: 'compact' | 'hero';
  showMarkers?: boolean;
  safeInsets?: TwinSafeInsets;
  pulsedMetrics?: TwinMetricKey[];
  pulseTimestamp?: string | null;
  onSelectMetric: (metric: TwinMetricKey) => void;
  onSelectCategory?: (category: TwinCategoryId) => void;
  onWebGLUnavailable: (reason?: string) => void;
}

export const AstronautTwinCanvas: React.FC<AstronautTwinCanvasProps> = ({
  snapshot,
  selectedMetric,
  focusView,
  activeCategory = null,
  hotspotMode = 'metrics',
  visualizationMode = 'mission',
  visorOpen = true,
  simpleMode,
  resetCameraSignal,
  variant = 'compact',
  showMarkers = true,
  safeInsets,
  pulsedMetrics,
  pulseTimestamp,
  onSelectMetric,
  onSelectCategory,
  onWebGLUnavailable,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);

  // Refs synced on render so imperative animation loop reads latest state with zero teardown
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const rigRef = useRef<AstronautTwinRig | null>(null);
  const lastAppliedCrewRef = useRef<string>(snapshot.astronautId);

  useEffect(() => {
    if (rigRef.current && lastAppliedCrewRef.current !== snapshot.astronautId) {
      lastAppliedCrewRef.current = snapshot.astronautId;
      rigRef.current.applyAppearance(
        ASTRONAUT_APPEARANCES[snapshot.astronautId] ?? ASTRONAUT_APPEARANCES.crew1
      );
    }
  }, [snapshot.astronautId]);
  const selectedMetricRef = useRef(selectedMetric);
  selectedMetricRef.current = selectedMetric;
  const focusViewRef = useRef(focusView);
  focusViewRef.current = focusView;
  const activeCategoryRef = useRef(activeCategory);
  activeCategoryRef.current = activeCategory;
  const hotspotModeRef = useRef(hotspotMode);
  hotspotModeRef.current = hotspotMode;
  const visualizationModeRef = useRef(visualizationMode);
  visualizationModeRef.current = visualizationMode;
  const visorOpenRef = useRef(visorOpen);
  visorOpenRef.current = visorOpen;
  const simpleModeRef = useRef(simpleMode);
  simpleModeRef.current = simpleMode;
  const variantRef = useRef(variant);
  variantRef.current = variant;
  const showMarkersRef = useRef(showMarkers);
  showMarkersRef.current = showMarkers;
  const safeInsetsRef = useRef<TwinSafeInsets | undefined>(safeInsets);
  safeInsetsRef.current = safeInsets;
  const onSelectMetricRef = useRef(onSelectMetric);
  onSelectMetricRef.current = onSelectMetric;
  const onSelectCategoryRef = useRef(onSelectCategory);
  onSelectCategoryRef.current = onSelectCategory;
  const onWebGLUnavailableRef = useRef(onWebGLUnavailable);
  onWebGLUnavailableRef.current = onWebGLUnavailable;

  // Finite one-shot live ingestion flare map (markerId -> remaining seconds)
  const flareTimersRef = useRef<Record<TwinMetricKey, number>>({
    resting_hr: 0,
    hrv_rmssd: 0,
    sleep_duration: 0,
    sleep_timing: 0,
    activity: 0,
    skin_temp_dev: 0,
  });

  useEffect(() => {
    if (!pulseTimestamp || !pulsedMetrics || pulsedMetrics.length === 0) return;
    for (const m of pulsedMetrics) {
      flareTimersRef.current[m] = 0.85;
    }
  }, [pulseTimestamp, pulsedMetrics]);

  // Camera transition trigger ref
  const cameraTransitionRef = useRef<{
    active: boolean;
    preset: CameraPreset;
  }>({
    active: false,
    preset: CAMERA_PRESETS.overall,
  });

  // Trigger camera glide on focusView, activeCategory, or resetCameraSignal change
  const lastPresetKeyRef = useRef<string>(`${focusView}:${activeCategory ?? 'none'}:${resetCameraSignal}:${variant}`);
  useEffect(() => {
    const nextKey = `${focusView}:${activeCategory ?? 'none'}:${resetCameraSignal}:${variant}`;
    if (lastPresetKeyRef.current !== nextKey) {
      lastPresetKeyRef.current = nextKey;
      const preset =
        activeCategory !== null
          ? CAMERA_PRESETS[activeCategory]
          : variant === 'hero' && focusView === 'overall'
          ? HERO_OVERALL_PRESET
          : CAMERA_PRESETS[focusView];
      cameraTransitionRef.current = {
        active: true,
        preset,
      };
    }
  }, [focusView, activeCategory, resetCameraSignal, variant]);

  // DOM refs for screen-projected leader lines & callout chips (60fps with 0 React re-renders)
  const lineRefs = useRef<Record<TwinMetricKey, SVGLineElement | null>>({
    resting_hr: null,
    hrv_rmssd: null,
    sleep_duration: null,
    sleep_timing: null,
    activity: null,
    skin_temp_dev: null,
  });
  const dotRefs = useRef<Record<TwinMetricKey, SVGCircleElement | null>>({
    resting_hr: null,
    hrv_rmssd: null,
    sleep_duration: null,
    sleep_timing: null,
    activity: null,
    skin_temp_dev: null,
  });
  const chipRefs = useRef<Record<TwinMetricKey, HTMLButtonElement | null>>({
    resting_hr: null,
    hrv_rmssd: null,
    sleep_duration: null,
    sleep_timing: null,
    activity: null,
    skin_temp_dev: null,
  });

  const catLineRefs = useRef<Record<TwinCategoryId, SVGLineElement | null>>({
    cardiovascular: null,
    sleep: null,
    bone: null,
    immune: null,
  });
  const catDotRefs = useRef<Record<TwinCategoryId, SVGCircleElement | null>>({
    cardiovascular: null,
    sleep: null,
    bone: null,
    immune: null,
  });
  const catChipRefs = useRef<Record<TwinCategoryId, HTMLButtonElement | null>>({
    cardiovascular: null,
    sleep: null,
    bone: null,
    immune: null,
  });

  const [hoveredMetric, setHoveredMetric] = useState<TwinMetricKey | null>(null);
  const hoveredMetricRef = useRef<TwinMetricKey | null>(null);
  hoveredMetricRef.current = hoveredMetric;
  const [hoveredCategory, setHoveredCategory] = useState<TwinCategoryId | null>(null);
  const hoveredCategoryRef = useRef<TwinCategoryId | null>(null);
  hoveredCategoryRef.current = hoveredCategory;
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

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 360);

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

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 45);
    const initialPreset =
      variantRef.current === 'hero' && focusViewRef.current === 'overall'
        ? HERO_OVERALL_PRESET
        : CAMERA_PRESETS[focusViewRef.current] ?? CAMERA_PRESETS.overall;
    camera.position.set(...initialPreset.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...initialPreset.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.065;
    controls.enablePan = false;
    controls.minDistance = 0.85;
    controls.maxDistance = 5.4;
    controls.minPolarAngle = Math.PI * 0.16;
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.rotateSpeed = 0.72;
    controls.zoomSpeed = 0.85;
    controls.update();

    let isDraggingControls = false;
    const handleControlsStart = () => {
      isDraggingControls = true;
      cameraTransitionRef.current.active = false;
    };
    const handleControlsEnd = () => {
      isDraggingControls = false;
    };
    controls.addEventListener('start', handleControlsStart);
    controls.addEventListener('end', handleControlsEnd);

    // 3-Point Aerospace Studio Lighting + Softbox Area Highlights (on hardware GL)
    const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x0b101b, 0.62);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff7ed, 1.95);
    keyLight.position.set(2.4, 3.8, 3.2);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 0.5;
      keyLight.shadow.camera.far = 11;
      keyLight.shadow.camera.left = -1.6;
      keyLight.shadow.camera.right = 1.6;
      keyLight.shadow.camera.top = 2.4;
      keyLight.shadow.camera.bottom = -0.4;
      keyLight.shadow.bias = -0.0004;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.05);
    rimLight.position.set(-2.6, 2.2, -2.2);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xe0f2fe, 0.58);
    fillLight.position.set(-2.0, 1.45, 2.3);
    scene.add(fillLight);

    // Subtle frontal face fill so facial expression inside helmet is naturally illuminated
    const faceFillLight = new THREE.PointLight(0xfff1e6, 0.42, 2.0);
    faceFillLight.position.set(0.18, 1.66, 0.95);
    scene.add(faceFillLight);

    const baseUpLight = new THREE.PointLight(0x38bdf8, 0.58, 3.4);
    baseUpLight.position.set(0, 0.14, 0.35);
    scene.add(baseUpLight);

    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const keySoftbox = new THREE.RectAreaLight(0xf0f9ff, 1.85, 2.0, 2.8);
      keySoftbox.position.set(2.3, 1.75, 2.1);
      keySoftbox.lookAt(0, 1.15, 0);
      scene.add(keySoftbox);

      const rimSoftbox = new THREE.RectAreaLight(0x38bdf8, 1.25, 1.6, 2.6);
      rimSoftbox.position.set(-2.2, 1.55, -1.8);
      rimSoftbox.lookAt(0, 1.15, 0);
      scene.add(rimSoftbox);
    }

    // Build Proportional Humanoid Astronaut + Anatomy Rig
    const rig = buildAstronautTwinScene(isSoftwareGl, {
      appearance:
        ASTRONAUT_APPEARANCES[snapshotRef.current.astronautId] ?? ASTRONAUT_APPEARANCES.crew1,
    });
    rigRef.current = rig;
    lastAppliedCrewRef.current = snapshotRef.current.astronautId;
    scene.add(rig.root);
    let anatomyBlend = visualizationModeRef.current === 'anatomy' ? 1 : 0;

    // Reduced-motion listener
    const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    let prefersReducedMotion = motionQuery.matches;
    const handleMotionChange = (e: MediaQueryListEvent) => {
      prefersReducedMotion = e.matches;
    };
    motionQuery.addEventListener('change', handleMotionChange);

    // Pointer hover, parallax, and raycast click
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let pointerNormX = 0;
    let pointerNormY = 0;
    let pointerInside = false;
    let pointerDownClientX = 0;
    let pointerDownClientY = 0;
    let lastRaycastMs = 0;

    const updatePointerNdc = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointerNormX = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNormY = -((clientY - rect.top) / rect.height) * 2 + 1;
      pointerNdc.set(pointerNormX, pointerNormY);
    };

    const handlePointerMove = (e: PointerEvent) => {
      pointerInside = true;
      updatePointerNdc(e.clientX, e.clientY);
      const now = performance.now();
      if (now - lastRaycastMs > 48 && !isDraggingControls && !simpleModeRef.current) {
        lastRaycastMs = now;
        raycaster.setFromCamera(pointerNdc, camera);
        const isCatMode = hotspotModeRef.current === 'categories';
        const targets = isCatMode ? rig.categoryHitTargets : rig.hitTargets;
        const hits = raycaster.intersectObjects(targets, false);
        if (isCatMode) {
          const nextCat =
            hits.length > 0 ? (hits[0].object.userData.categoryId as TwinCategoryId) : null;
          if (nextCat !== hoveredCategoryRef.current) setHoveredCategory(nextCat);
          if (hoveredMetricRef.current !== null) setHoveredMetric(null);
          renderer.domElement.style.cursor = nextCat ? 'pointer' : 'grab';
        } else {
          const nextHover =
            hits.length > 0 ? (hits[0].object.userData.metricId as TwinMetricKey) : null;
          if (nextHover !== hoveredMetricRef.current) setHoveredMetric(nextHover);
          if (hoveredCategoryRef.current !== null) setHoveredCategory(null);
          renderer.domElement.style.cursor = nextHover ? 'pointer' : 'grab';
        }
      }
    };

    const handlePointerDown = (e: PointerEvent) => {
      pointerDownClientX = e.clientX;
      pointerDownClientY = e.clientY;
      renderer.domElement.style.cursor = 'grabbing';
    };

    const handlePointerUp = (e: PointerEvent) => {
      const isCatMode = hotspotModeRef.current === 'categories';
      renderer.domElement.style.cursor =
        (isCatMode ? hoveredCategoryRef.current : hoveredMetricRef.current) ? 'pointer' : 'grab';
      const moved = Math.hypot(e.clientX - pointerDownClientX, e.clientY - pointerDownClientY);
      if (moved > 6 || simpleModeRef.current) return;
      updatePointerNdc(e.clientX, e.clientY);
      raycaster.setFromCamera(pointerNdc, camera);
      const targets = isCatMode ? rig.categoryHitTargets : rig.hitTargets;
      const hits = raycaster.intersectObjects(targets, false);
      if (hits.length > 0) {
        if (isCatMode) {
          const hitCat = hits[0].object.userData.categoryId as TwinCategoryId | undefined;
          if (hitCat && onSelectCategoryRef.current) {
            onSelectCategoryRef.current(hitCat);
          }
        } else {
          const hitMetric = hits[0].object.userData.metricId as TwinMetricKey | undefined;
          if (hitMetric) {
            onSelectMetricRef.current(hitMetric);
          }
        }
      }
    };

    const handlePointerLeave = () => {
      pointerInside = false;
      if (hoveredMetricRef.current !== null) setHoveredMetric(null);
      if (hoveredCategoryRef.current !== null) setHoveredCategory(null);
      renderer.domElement.style.cursor = 'grab';
    };

    renderer.domElement.style.cursor = 'grab';
    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);
    renderer.domElement.addEventListener('pointerleave', handlePointerLeave);

    // WebGL context loss safety
    const handleContextLost = (evt: Event) => {
      evt.preventDefault();
      onWebGLUnavailableRef.current('WebGL rendering context lost.');
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    // Responsive container sizing
    let viewportW = width;
    let viewportH = height;
    let currentShiftX = 0;
    let lastAppliedShiftX = 0;
    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(Math.floor(entry.contentRect.width), 280);
      const h = Math.max(Math.floor(entry.contentRect.height), 320);
      if (w === viewportW && h === viewportH) return;
      viewportW = w;
      viewportH = h;
      lastAppliedShiftX = Number.NaN;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    });
    resizeObserver.observe(container);

    // Software-WebGL fence pacing helper (per threejs/SKILL.md)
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
          timeoutId = window.setTimeout(next, 80);
          return;
        }
        gl2.flush();
        const poll = () => {
          if (disposed) {
            gl2.deleteSync(sync);
            return;
          }
          const status = gl2.clientWaitSync(sync, 0, 0);
          if (status === gl2.TIMEOUT_EXPIRED) {
            timeoutId = window.setTimeout(poll, 8);
          } else {
            gl2.deleteSync(sync);
            timeoutId = window.setTimeout(next, 80);
          }
        };
        timeoutId = window.setTimeout(poll, 8);
      } else {
        rafId = window.requestAnimationFrame(next);
      }
    };

    let prevMs = performance.now();
    let elapsed = 0;
    let firstFrameDrawn = false;

    const tick = () => {
      if (disposed) return;
      const nowMs = performance.now();
      const dt = Math.min((nowMs - prevMs) / 1000, 0.1);
      prevMs = nowMs;
      elapsed += dt;

      const snap = snapshotRef.current;
      const activeMetric = selectedMetricRef.current;
      const activeFocus = focusViewRef.current;
      const isSimple = simpleModeRef.current;
      const motionAllowed = !prefersReducedMotion;

      // 1. Subtle idle floating, natural ribcage breathing + orbital rotation + pointer parallax
      if (motionAllowed && !isSimple) {
        const breath = Math.sin(elapsed * 1.35) * 0.5 + 0.5;
        rig.astronautGroup.position.y = Math.sin(elapsed * 1.1) * 0.009;
        rig.chestBreathingGroup.scale.set(
          1 + breath * 0.012,
          1 + breath * 0.005,
          1 + breath * 0.018
        );
        if (rig.orbitalRingOuter) rig.orbitalRingOuter.rotation.z += dt * 0.07;
        if (rig.orbitalRingInner) rig.orbitalRingInner.rotation.z -= dt * 0.1;
        if (rig.particles) rig.particles.rotation.y += dt * 0.022;
      } else {
        rig.astronautGroup.position.y = 0;
        rig.chestBreathingGroup.scale.set(1, 1, 1);
      }

      const targetYaw = pointerInside && motionAllowed && !isDraggingControls ? pointerNormX * 0.12 : 0;
      const targetHeadPitch =
        pointerInside && motionAllowed && !isDraggingControls ? -pointerNormY * 0.07 : 0;
      rig.headGroup.rotation.y = THREE.MathUtils.damp(rig.headGroup.rotation.y, targetYaw, 4.5, dt);
      rig.headGroup.rotation.x = THREE.MathUtils.damp(
        rig.headGroup.rotation.x,
        targetHeadPitch,
        4.5,
        dt
      );
      rig.upperTorsoGroup.rotation.y = THREE.MathUtils.damp(
        rig.upperTorsoGroup.rotation.y,
        targetYaw * 0.35,
        3.5,
        dt
      );

      // 1B. Smooth Openable EVA Sun-Visor & Mission <-> Anatomy Mode Cross-Fade
      const targetVisorPitch = visorOpenRef.current ? -0.82 : 0.0;
      const visorRate = motionAllowed ? 7.0 : 100;
      rig.visorPivot.rotation.x = THREE.MathUtils.damp(
        rig.visorPivot.rotation.x,
        targetVisorPitch,
        visorRate,
        dt
      );

      const targetAnatomy = visualizationModeRef.current === 'anatomy' ? 1 : 0;
      anatomyBlend = THREE.MathUtils.damp(anatomyBlend, targetAnatomy, motionAllowed ? 6.0 : 100, dt);
      const suitFade = 1 - anatomyBlend;

      const showSuit = suitFade > 0.02;
      rig.suitRoot.visible = showSuit;
      const suitUpperObj = rig.suitRoot.userData.suitUpperTorsoGroup as THREE.Object3D | undefined;
      const helmetObj = rig.suitRoot.userData.helmetGroup as THREE.Object3D | undefined;
      const humanHeadObj = rig.suitRoot.userData.humanHeadGroup as THREE.Object3D | undefined;
      if (suitUpperObj) suitUpperObj.visible = showSuit;
      if (helmetObj) helmetObj.visible = showSuit;
      if (humanHeadObj) humanHeadObj.visible = showSuit;

      if (showSuit) {
        for (const item of rig.suitFadeMaterials) {
          let effBaseOpacity = item.baseOpacity;
          if (item.mat === rig.sunVisorMaterial) {
            effBaseOpacity = visorOpenRef.current ? 0.22 : 0.56;
          }
          if (suitFade >= 0.99) {
            item.mat.transparent = item.baseTransparent;
            item.mat.depthWrite = item.baseDepthWrite;
            item.mat.opacity = effBaseOpacity;
          } else {
            item.mat.transparent = true;
            item.mat.depthWrite = false;
            item.mat.opacity = effBaseOpacity * suitFade;
          }
        }
      }

      const showAnatomyShell = anatomyBlend > 0.02;
      if (rig.anatomyRoot) {
        rig.anatomyRoot.visible = showAnatomyShell;
      }
      if (showAnatomyShell && rig.anatomyRig) {
        rig.anatomyRig.shellMaterial.opacity = anatomyBlend * 0.23;
      }

      // 2. Smooth camera preset interpolation (cancelled immediately on user OrbitControls start)
      if (cameraTransitionRef.current.active) {
        const preset = cameraTransitionRef.current.preset;
        _targetCamPos.set(...preset.pos);
        _targetLookAt.set(...preset.target);

        const dampRate = motionAllowed ? 5.2 : 100;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCamPos.x, dampRate, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCamPos.y, dampRate, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCamPos.z, dampRate, dt);

        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLookAt.x, dampRate, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLookAt.y, dampRate, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLookAt.z, dampRate, dt);

        if (
          camera.position.distanceToSquared(_targetCamPos) < 0.0004 &&
          controls.target.distanceToSquared(_targetLookAt) < 0.0004
        ) {
          cameraTransitionRef.current.active = false;
        }
      }

      controls.update();

      // 3. Reactive Telemetry Color, Zone Highlights, Anatomical Systems & Heartbeat Cadence
      const overallHex = statusColorHex(snap.overallStatus);
      _targetColor.setHex(overallHex);
      rig.holoBaseRing.material.color.lerp(_targetColor, Math.min(1, dt * 6));
      rig.chestScreenMaterial.emissive.lerp(_targetColor, Math.min(1, dt * 5));

      const activeCat = activeCategoryRef.current;
      const isCatMode = hotspotModeRef.current === 'categories';

      for (const z of rig.zoneHighlights) {
        const mat = z.mesh.material;
        const targetOpacity =
          activeCat === z.viewGroup || (!activeCat && activeFocus === z.viewGroup) ? 0.56 : 0.0;
        mat.opacity = THREE.MathUtils.damp(mat.opacity, targetOpacity, 6, dt);
      }

      // Fade anatomical systems cleanly for Mission focus or Anatomy Mode inspection
      const hasSpecificSelection =
        activeCat !== null || (activeFocus !== 'overall' && activeFocus !== 'activity' && activeFocus !== 'temperature');

      for (const catMeta of TWIN_CATEGORIES) {
        const overlay = rig.anatomicalOverlays[catMeta.id];
        if (!overlay) continue;
        const isOverlayActive =
          activeCat === catMeta.id ||
          (!activeCat && activeFocus === catMeta.focusView);

        let targetOp = 0.0;
        if (anatomyBlend > 0.05) {
          if (isOverlayActive) {
            targetOp = 0.94;
          } else if (hasSpecificSelection) {
            // Subtle contextual skeleton/organs around the active system
            targetOp = (catMeta.id === 'bone' ? 0.24 : 0.14) * anatomyBlend;
          } else {
            // Full Anatomy overview highlights cardiovascular + skeletal + sleep + immune proportionally
            const baseOverview =
              catMeta.id === 'cardiovascular'
                ? 0.78
                : catMeta.id === 'bone'
                ? 0.56
                : catMeta.id === 'sleep'
                ? 0.42
                : 0.28;
            targetOp = baseOverview * anatomyBlend;
          }
        } else {
          targetOp = isOverlayActive ? 0.68 : 0.0;
        }

        overlay.group.visible = targetOp > 0.01 || overlay.materials.some((m) => m.opacity > 0.01);
        for (const m of overlay.materials) {
          m.opacity = THREE.MathUtils.damp(m.opacity, targetOp, 6, dt);
        }

        if (catMeta.id === 'cardiovascular' && overlay.heartBeacon && rig.anatomyRig) {
          const bpm = snap.heartRateBpm;
          const shouldPulse =
            bpm !== null && motionAllowed && (isOverlayActive || anatomyBlend > 0.25);
          if (shouldPulse && bpm !== null) {
            const beatPhase = (elapsed * (bpm / 60)) % 1;
            const pulse =
              Math.exp(-Math.pow((beatPhase - 0.14) * 9, 2)) +
              0.5 * Math.exp(-Math.pow((beatPhase - 0.34) * 11, 2));
            overlay.heartBeacon.scale.setScalar(1 + pulse * 0.16);
            rig.anatomyRig.heartOrganMat.emissiveIntensity = 0.78 + pulse * 0.85;
          } else {
            overlay.heartBeacon.scale.setScalar(1);
            rig.anatomyRig.heartOrganMat.emissiveIntensity = 0.78;
          }
        }
      }

      // Metric markers (visible when hotspotMode === 'metrics')
      for (const id of TWIN_METRIC_ORDER) {
        const marker = rig.markers[id];
        if (!marker) continue;
        const info = snap.indicators[id];
        const isSelected = activeMetric === id;
        const isHovered = hoveredMetricRef.current === id;
        const inFocus = activeFocus === 'overall' || marker.viewGroup === activeFocus;

        const hex = statusColorHex(info.status);
        _targetColor.setHex(hex);
        marker.ringMesh.material.color.lerp(_targetColor, Math.min(1, dt * 8));
        marker.ringMesh.material.emissive.lerp(_targetColor, Math.min(1, dt * 8));
        marker.coreMesh.material.emissive.lerp(_targetColor, Math.min(1, dt * 8));

        const flare = Math.max(0, flareTimersRef.current[id]);
        if (flare > 0) {
          flareTimersRef.current[id] = Math.max(0, flare - dt);
        }
        const flareBoost = motionAllowed ? flare : 0;

        const targetScale =
          (isSelected ? 1.32 : isHovered ? 1.18 : inFocus ? 0.96 : 0.68) + flareBoost * 0.22;
        const nextScale = THREE.MathUtils.damp(marker.anchor.scale.x, targetScale, 8, dt);
        marker.anchor.scale.setScalar(nextScale);

        marker.anchor.visible = !isCatMode && !isSimple;
        marker.ringMesh.material.opacity = isSimple || isCatMode ? 0 : inFocus || isSelected ? 0.92 : 0.35;
        marker.ringMesh.material.emissiveIntensity =
          (isSelected ? 1.4 : isHovered ? 1.1 : 0.65) + flareBoost * 1.15;
        marker.ringMesh.quaternion.copy(camera.quaternion);
      }

      // Category hotspots (visible when hotspotMode === 'categories')
      for (const catMeta of TWIN_CATEGORIES) {
        const spot = rig.categoryHotspots[catMeta.id];
        if (!spot) continue;
        const catStatus = categoryStatusFromSnapshot(snap, catMeta.id);
        const isSelectedCat = activeCat === catMeta.id;
        const isHoveredCat = hoveredCategoryRef.current === catMeta.id;

        const hex = statusColorHex(catStatus);
        _targetColor.setHex(hex);
        spot.ringMesh.material.color.lerp(_targetColor, Math.min(1, dt * 8));
        spot.ringMesh.material.emissive.lerp(_targetColor, Math.min(1, dt * 8));
        spot.coreMesh.material.emissive.lerp(_targetColor, Math.min(1, dt * 8));

        const targetScale = isSelectedCat ? 1.35 : isHoveredCat ? 1.2 : 1.0;
        const nextScale = THREE.MathUtils.damp(spot.anchor.scale.x, targetScale, 8, dt);
        spot.anchor.scale.setScalar(nextScale);

        spot.anchor.visible = isCatMode && !isSimple;
        spot.ringMesh.material.opacity = isCatMode && !isSimple ? (isSelectedCat ? 1.0 : 0.88) : 0;
        spot.ringMesh.material.emissiveIntensity = isSelectedCat ? 1.45 : isHoveredCat ? 1.15 : 0.8;
        spot.ringMesh.quaternion.copy(camera.quaternion);
      }

      // 3B. Smoothly re-center 3D astronaut inside unobstructed viewport when safeInsets are present
      const activeInsets = safeInsetsRef.current;
      const safeLeft = activeInsets?.left ?? (variantRef.current === 'hero' ? 24 : 16);
      const safeRight = activeInsets?.right ?? (variantRef.current === 'hero' ? 24 : 16);
      const desiredShiftX =
        activeInsets && viewportW >= 640 ? -((safeLeft - safeRight) * 0.5) : 0;
      currentShiftX = motionAllowed
        ? THREE.MathUtils.damp(currentShiftX, desiredShiftX, 8.5, dt)
        : desiredShiftX;
      if (
        Number.isNaN(lastAppliedShiftX) ||
        Math.abs(currentShiftX - lastAppliedShiftX) > 0.35
      ) {
        lastAppliedShiftX = currentShiftX;
        if (Math.abs(currentShiftX) < 0.4) {
          if (camera.view?.enabled) {
            camera.clearViewOffset();
            camera.updateProjectionMatrix();
          }
        } else {
          camera.setViewOffset(viewportW, viewportH, currentShiftX, 0, viewportW, viewportH);
          camera.updateProjectionMatrix();
        }
      }

      // 4. Render WebGL frame
      renderer.render(scene, camera);
      if (!firstFrameDrawn) {
        firstFrameDrawn = true;
        setSceneReady(true);
      }

      // 5. Project 3D anchor coordinates onto 2D overlay refs (zero React re-renders!)
      if (!isSimple && showMarkersRef.current) {
        const isHero = variantRef.current === 'hero';
        const minY = (activeInsets?.top ?? (isHero ? 26 : 30)) + 20;
        const maxY = Math.max(
          minY + 110,
          viewportH - (activeInsets?.bottom ?? (isHero ? 42 : 48)) - 22
        );
        const effLeft = viewportW >= 640 ? safeLeft : 14;
        const effRight = viewportW >= 640 ? safeRight : 14;
        const availW = Math.max(0, viewportW - effLeft - effRight);

        // Compute projected center of the astronaut torso so callouts bracket the model cleanly
        _worldPos.set(0, 1.0, 0);
        _projVec.copy(_worldPos).project(camera);
        const rawAstroCenterX = (_projVec.x * 0.5 + 0.5) * viewportW;
        const astroCenterX = Math.max(
          effLeft + 136,
          Math.min(viewportW - effRight - 136, rawAstroCenterX)
        );
        const minSideSpace = Math.min(astroCenterX - effLeft, viewportW - effRight - astroCenterX);
        const lateralMinOffset = isHero
          ? Math.min(182, Math.max(92, minSideSpace * 0.44))
          : Math.min(150, Math.max(82, minSideSpace * 0.46));

        _leftCallouts.length = 0;
        _rightCallouts.length = 0;

        if (isCatMode) {
          const chipW = 148;
          for (const catMeta of TWIN_CATEGORIES) {
            const spot = rig.categoryHotspots[catMeta.id];
            const lineEl = catLineRefs.current[catMeta.id];
            const dotEl = catDotRefs.current[catMeta.id];
            const chipEl = catChipRefs.current[catMeta.id];
            if (!spot || !lineEl || !dotEl || !chipEl) continue;

            spot.anchor.getWorldPosition(_worldPos);
            _projVec.copy(_worldPos).project(camera);
            const visible = _projVec.z > -1 && _projVec.z < 1;
            const sx = (_projVec.x * 0.5 + 0.5) * viewportW;
            const sy = (-_projVec.y * 0.5 + 0.5) * viewportH;

            if (!visible || viewportW < 380 || availW < 290) {
              lineEl.style.opacity = '0';
              dotEl.style.opacity = '0';
              chipEl.style.opacity = '0';
              chipEl.style.pointerEvents = 'none';
              continue;
            }

            const pref = CATEGORY_CALLOUT_PREF[catMeta.id];
            const anchorLeftSide = pref.side === 'left';
            const chipX = anchorLeftSide
              ? Math.max(effLeft + chipW, Math.min(astroCenterX - lateralMinOffset, sx - 96))
              : Math.min(viewportW - effRight - chipW, Math.max(astroCenterX + lateralMinOffset, sx + 96));
            const chipY = Math.max(minY, Math.min(maxY, sy + pref.dy));
            const opacity = activeCat === null || activeCat === catMeta.id ? '1' : '0.45';

            const item: ProjectedCallout = {
              sx,
              sy,
              chipX,
              chipY,
              anchorLeftSide,
              opacity,
              lineEl,
              dotEl,
              chipEl,
            };
            if (anchorLeftSide) _leftCallouts.push(item);
            else _rightCallouts.push(item);
          }

          resolveVerticalCollisions(_leftCallouts, minY, maxY, 52);
          resolveVerticalCollisions(_rightCallouts, minY, maxY, 52);

          for (const item of _leftCallouts) {
            item.lineEl.setAttribute('x1', item.sx.toFixed(1));
            item.lineEl.setAttribute('y1', item.sy.toFixed(1));
            item.lineEl.setAttribute('x2', item.chipX.toFixed(1));
            item.lineEl.setAttribute('y2', item.chipY.toFixed(1));
            item.lineEl.style.opacity = item.opacity;
            item.dotEl.setAttribute('cx', item.sx.toFixed(1));
            item.dotEl.setAttribute('cy', item.sy.toFixed(1));
            item.dotEl.style.opacity = item.opacity;
            item.chipEl.style.opacity = item.opacity;
            item.chipEl.style.pointerEvents = 'auto';
            item.chipEl.style.transform = `translate3d(${(item.chipX - chipW).toFixed(1)}px, ${(item.chipY - 21).toFixed(1)}px, 0)`;
          }
          for (const item of _rightCallouts) {
            item.lineEl.setAttribute('x1', item.sx.toFixed(1));
            item.lineEl.setAttribute('y1', item.sy.toFixed(1));
            item.lineEl.setAttribute('x2', item.chipX.toFixed(1));
            item.lineEl.setAttribute('y2', item.chipY.toFixed(1));
            item.lineEl.style.opacity = item.opacity;
            item.dotEl.setAttribute('cx', item.sx.toFixed(1));
            item.dotEl.setAttribute('cy', item.sy.toFixed(1));
            item.dotEl.style.opacity = item.opacity;
            item.chipEl.style.opacity = item.opacity;
            item.chipEl.style.pointerEvents = 'auto';
            item.chipEl.style.transform = `translate3d(${item.chipX.toFixed(1)}px, ${(item.chipY - 21).toFixed(1)}px, 0)`;
          }
        } else {
          const chipW = 130;
          for (const id of TWIN_METRIC_ORDER) {
            const marker = rig.markers[id];
            const lineEl = lineRefs.current[id];
            const dotEl = dotRefs.current[id];
            const chipEl = chipRefs.current[id];
            if (!marker || !lineEl || !dotEl || !chipEl) continue;

            marker.anchor.getWorldPosition(_worldPos);
            _projVec.copy(_worldPos).project(camera);

            const visible = _projVec.z > -1 && _projVec.z < 1;
            const sx = (_projVec.x * 0.5 + 0.5) * viewportW;
            const sy = (-_projVec.y * 0.5 + 0.5) * viewportH;

            if (!visible || viewportW < 420 || availW < 280) {
              lineEl.style.opacity = '0';
              dotEl.style.opacity = '0';
              chipEl.style.opacity = '0';
              chipEl.style.pointerEvents = 'none';
              continue;
            }

            const pref = CALLOUT_SIDE_PREF[id];
            const anchorLeftSide =
              sx < astroCenterX - 18 || (Math.abs(sx - astroCenterX) <= 18 && pref.side === 'left');
            const chipX = anchorLeftSide
              ? Math.max(effLeft + chipW, Math.min(astroCenterX - lateralMinOffset, sx - 104))
              : Math.min(viewportW - effRight - chipW, Math.max(astroCenterX + lateralMinOffset, sx + 104));
            const chipY = Math.max(minY, Math.min(maxY, sy + pref.dy));

            const inFocus = activeFocus === 'overall' || marker.viewGroup === activeFocus;
            const isSelected = activeMetric === id;
            const opacity = isSelected ? '1' : inFocus ? '0.9' : '0.32';

            const item: ProjectedCallout = {
              sx,
              sy,
              chipX,
              chipY,
              anchorLeftSide,
              opacity,
              lineEl,
              dotEl,
              chipEl,
            };
            if (anchorLeftSide) _leftCallouts.push(item);
            else _rightCallouts.push(item);
          }

          resolveVerticalCollisions(_leftCallouts, minY, maxY, 50);
          resolveVerticalCollisions(_rightCallouts, minY, maxY, 50);

          for (const item of _leftCallouts) {
            item.lineEl.setAttribute('x1', item.sx.toFixed(1));
            item.lineEl.setAttribute('y1', item.sy.toFixed(1));
            item.lineEl.setAttribute('x2', item.chipX.toFixed(1));
            item.lineEl.setAttribute('y2', item.chipY.toFixed(1));
            item.lineEl.style.opacity = item.opacity;
            item.dotEl.setAttribute('cx', item.sx.toFixed(1));
            item.dotEl.setAttribute('cy', item.sy.toFixed(1));
            item.dotEl.style.opacity = item.opacity;
            item.chipEl.style.opacity = item.opacity;
            item.chipEl.style.pointerEvents = 'auto';
            item.chipEl.style.transform = `translate3d(${(item.chipX - chipW).toFixed(1)}px, ${(item.chipY - 19).toFixed(1)}px, 0)`;
          }
          for (const item of _rightCallouts) {
            item.lineEl.setAttribute('x1', item.sx.toFixed(1));
            item.lineEl.setAttribute('y1', item.sy.toFixed(1));
            item.lineEl.setAttribute('x2', item.chipX.toFixed(1));
            item.lineEl.setAttribute('y2', item.chipY.toFixed(1));
            item.lineEl.style.opacity = item.opacity;
            item.dotEl.setAttribute('cx', item.sx.toFixed(1));
            item.dotEl.setAttribute('cy', item.sy.toFixed(1));
            item.dotEl.style.opacity = item.opacity;
            item.chipEl.style.opacity = item.opacity;
            item.chipEl.style.pointerEvents = 'auto';
            item.chipEl.style.transform = `translate3d(${item.chipX.toFixed(1)}px, ${(item.chipY - 19).toFixed(1)}px, 0)`;
          }
        }
      }

      afterDraw(tick);
    };

    afterDraw(tick);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timeoutId);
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
      rigRef.current = null;
      envTarget.dispose();
      pmremGenerator.dispose();
      renderer.dispose();

      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
    };
  }, []);

  const badgeToneClass = (status: TwinTelemetrySnapshot['indicators'][TwinMetricKey]['status'], selected: boolean) => {
    if (selected) {
      return 'bg-[#0b1322] border-sky-400/70 text-slate-100';
    }
    if (status === 'elevated') {
      return 'bg-[#090e19]/92 border-red-400/45 text-red-200 hover:border-red-400/75';
    }
    if (status === 'watch') {
      return 'bg-[#090e19]/92 border-amber-400/45 text-amber-200 hover:border-amber-400/75';
    }
    if (status === 'missing') {
      return 'bg-[#090e19]/92 border-slate-700/80 text-slate-400 hover:border-slate-500';
    }
    return 'bg-[#090e19]/92 border-slate-700/75 text-slate-200 hover:border-sky-400/50';
  };

  return (
    <div ref={containerRef} className="relative w-full h-full min-h-[440px] select-none overflow-hidden">
      {/* Isolated WebGL mount container */}
      <div ref={mountRef} className="absolute inset-0" aria-label="Interactive 3D Astronaut Digital Twin viewport" />

      {/* Minimal WebGL first-frame loader */}
      <div
        className={`pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-[#060910] transition-opacity duration-300 ${
          sceneReady ? 'opacity-0' : 'opacity-100'
        }`}
        aria-hidden={sceneReady}
      >
        <MinimalOrbitalLoader label="Preparing 3D Twin…" size="sm" />
      </div>

      {/* Screen-projected SVG leader lines (updated imperatively at 0 React re-render cost) */}
      {!simpleMode && showMarkers && hotspotMode === 'metrics' && (
        <svg
          className="pointer-events-none absolute inset-0 w-full h-full hidden sm:block"
          aria-hidden="true"
        >
          {TWIN_METRIC_ORDER.map((id) => {
            const info = snapshot.indicators[id];
            const selected = selectedMetric === id;
            const stroke =
              info.status === 'elevated'
                ? 'rgba(248, 113, 113, 0.65)'
                : info.status === 'watch'
                ? 'rgba(251, 191, 36, 0.65)'
                : selected
                ? 'rgba(125, 211, 252, 0.78)'
                : 'rgba(148, 163, 184, 0.35)';
            return (
              <g key={id}>
                <line
                  ref={(el) => {
                    lineRefs.current[id] = el;
                  }}
                  stroke={stroke}
                  strokeWidth={selected ? 1.4 : 1}
                  strokeDasharray={selected ? undefined : '3 3'}
                  style={{ opacity: 0 }}
                />
                <circle
                  ref={(el) => {
                    dotRefs.current[id] = el;
                  }}
                  r={selected ? 3.5 : 2.5}
                  fill={stroke}
                  style={{ opacity: 0 }}
                />
              </g>
            );
          })}
        </svg>
      )}

      {/* Projected indicator chips placed laterally around silhouette (never backdrop-blurred) */}
      {!simpleMode && showMarkers && hotspotMode === 'metrics' && (
        <div className="pointer-events-none absolute inset-0 hidden sm:block">
          {TWIN_METRIC_ORDER.map((id) => {
            const info = snapshot.indicators[id];
            const selected = selectedMetric === id;
            const valueText =
              info.latestDisplay === 'Unavailable' || info.latestDisplay === 'No log today'
                ? 'N/A'
                : `${info.latestDisplay}${info.unit ? ` ${info.unit}` : ''}`;

            return (
              <button
                key={id}
                ref={(el) => {
                  chipRefs.current[id] = el;
                }}
                type="button"
                onClick={() => onSelectMetric(id)}
                style={{ opacity: 0, width: '130px' }}
                className={`absolute top-0 left-0 px-2.5 py-1.5 rounded-md border text-left transition-colors ${badgeToneClass(
                  info.status,
                  selected
                )}`}
              >
                <div className="text-[10px] font-medium text-slate-400 truncate leading-tight">
                  {id === 'skin_temp_dev' ? 'Skin Temp (Suppl.)' : info.shortLabel}
                </div>
                <div className="font-mono tabular-nums text-xs font-semibold truncate mt-0.5">
                  {valueText}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Screen-projected SVG leader lines for 4 Health Category Hotspots */}
      {!simpleMode && showMarkers && hotspotMode === 'categories' && (
        <svg
          className="pointer-events-none absolute inset-0 w-full h-full hidden sm:block"
          aria-hidden="true"
        >
          {TWIN_CATEGORIES.map((cat) => {
            const status = categoryStatusFromSnapshot(snapshot, cat.id);
            const selected = activeCategory === cat.id;
            const stroke =
              status === 'elevated'
                ? 'rgba(248, 113, 113, 0.72)'
                : status === 'watch'
                ? 'rgba(251, 191, 36, 0.72)'
                : selected
                ? 'rgba(125, 211, 252, 0.85)'
                : 'rgba(148, 163, 184, 0.42)';
            return (
              <g key={cat.id}>
                <line
                  ref={(el) => {
                    catLineRefs.current[cat.id] = el;
                  }}
                  stroke={stroke}
                  strokeWidth={selected ? 1.5 : 1.1}
                  strokeDasharray={selected ? undefined : '3 3'}
                  style={{ opacity: 0 }}
                />
                <circle
                  ref={(el) => {
                    catDotRefs.current[cat.id] = el;
                  }}
                  r={selected ? 4 : 3}
                  fill={stroke}
                  style={{ opacity: 0 }}
                />
              </g>
            );
          })}
        </svg>
      )}

      {/* Projected 4 Health Category Hotspot Badges */}
      {!simpleMode && showMarkers && hotspotMode === 'categories' && (
        <div className="pointer-events-none absolute inset-0 hidden sm:block">
          {TWIN_CATEGORIES.map((cat) => {
            const status = categoryStatusFromSnapshot(snapshot, cat.id);
            const selected = activeCategory === cat.id;
            const primaryInd = snapshot.indicators[cat.defaultMetric];
            const summaryValue =
              cat.id === 'cardiovascular'
                ? `HR ${snapshot.indicators.resting_hr.latestDisplay} · HRV ${snapshot.indicators.hrv_rmssd.latestDisplay}`
                : cat.id === 'sleep'
                ? `${primaryInd.latestDisplay}${primaryInd.unit ? ` ${primaryInd.unit}` : ''}`
                : cat.id === 'bone'
                ? primaryInd.latestDisplay === 'No log today'
                  ? 'Activity Log'
                  : `${primaryInd.latestDisplay} min`
                : 'Multi-Signal';

            return (
              <button
                key={cat.id}
                ref={(el) => {
                  catChipRefs.current[cat.id] = el;
                }}
                type="button"
                onClick={() => onSelectCategory?.(cat.id)}
                style={{ opacity: 0, width: '148px' }}
                className={`absolute top-0 left-0 px-2.5 py-1.5 rounded-md border text-left transition-colors ${badgeToneClass(
                  status,
                  selected
                )}`}
              >
                <div className="text-[11px] font-semibold text-slate-100 truncate leading-tight">
                  {cat.label}
                </div>
                <div className="font-mono tabular-nums text-[10px] text-sky-300 truncate mt-0.5">
                  {summaryValue}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default AstronautTwinCanvas;
