import * as THREE from 'three';
import type { TwinCategoryId, TwinFocusView, TwinMetricKey } from './twinModel';
import {
  createBellowsPbrMaps,
  createEyeIrisTexture,
  createMissionPatchTexture,
  createPlssDisplayTexture,
  createSkinPbrMaps,
  createSoftGlowSpriteTexture,
  createSuitPbrMaps,
} from './proceduralTextures';
import {
  createAnatomicalHumanFigure,
  createArticulatedHand,
  createLoftedGeometry,
  createSculptedHumanHead,
  ensureUv2,
  type AnatomyVisualizationRig,
} from './humanoidGeometry';

export interface TwinMarkerRig {
  id: TwinMetricKey;
  viewGroup: Exclude<TwinFocusView, 'overall'>;
  anchor: THREE.Object3D;
  ringMesh: THREE.Mesh<THREE.TorusGeometry, THREE.MeshStandardMaterial>;
  coreMesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  hitMesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
}

export interface TwinCategoryHotspotRig {
  id: TwinCategoryId;
  anchor: THREE.Object3D;
  ringMesh: THREE.Mesh<THREE.TorusGeometry, THREE.MeshStandardMaterial>;
  coreMesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  hitMesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
}

export interface AnatomicalOverlayRig {
  group: THREE.Group;
  materials: THREE.Material[];
  heartBeacon?: THREE.Object3D;
}

export interface ZoneHighlightRig {
  viewGroup: Exclude<TwinFocusView, 'overall'>;
  mesh: THREE.Mesh<THREE.TorusGeometry, THREE.MeshStandardMaterial>;
}

export interface AstronautAppearance {
  trimHex: number;
  patchHex: string;
  secondaryHex: number;
  hairColor: number;
  skinTint: number;
  phaseOffset: number;
}

export const ASTRONAUT_APPEARANCES: Record<string, AstronautAppearance> = {
  crew1: {
    // Cmdr. Elena Vance (CDR-01) — Commander cyan-sky trim, dark chestnut hair
    trimHex: 0x38bdf8,
    patchHex: '#38bdf8',
    secondaryHex: 0x26354a,
    hairColor: 0x3b2820,
    skinTint: 0xfff3eb,
    phaseOffset: 0.0,
  },
  crew2: {
    // Dr. Marcus Chen (FE-02) — Cobalt-ice trim, jet black hair
    trimHex: 0x60a5fa,
    patchHex: '#60a5fa',
    secondaryHex: 0x1e2c3f,
    hairColor: 0x16181f,
    skinTint: 0xf7e3d4,
    phaseOffset: 1.4,
  },
  crew3: {
    // Spec. Aria Patel (MS-03) — Ice-teal trim, deep espresso hair
    trimHex: 0x22d3ee,
    patchHex: '#22d3ee',
    secondaryHex: 0x253244,
    hairColor: 0x1f191a,
    skinTint: 0xd9ae94,
    phaseOffset: 2.8,
  },
  crew4: {
    // Lt. Jonas Lindqvist (FE-04) — Steel-indigo trim, Nordic ash-blonde hair
    trimHex: 0x818cf8,
    patchHex: '#818cf8',
    secondaryHex: 0x293449,
    hairColor: 0x9c8256,
    skinTint: 0xfff5ee,
    phaseOffset: 4.1,
  },
};

export interface BuildAstronautSceneOptions {
  liteMode?: boolean;
  appearance?: AstronautAppearance;
}

export interface AstronautTwinRig {
  root: THREE.Group;
  astronautGroup: THREE.Group;
  suitRoot: THREE.Group;
  anatomyRoot?: THREE.Group;
  headGroup: THREE.Group;
  upperTorsoGroup: THREE.Group;
  chestBreathingGroup: THREE.Group;
  leftForearmGroup: THREE.Group;
  visorPivot: THREE.Group;
  visorMaterial: THREE.MeshPhysicalMaterial;
  sunVisorMaterial: THREE.MeshPhysicalMaterial;
  chestScreenMaterial: THREE.MeshStandardMaterial;
  suitFadeMaterials: Array<{
    mat: THREE.Material;
    baseOpacity: number;
    baseTransparent: boolean;
    baseDepthWrite: boolean;
  }>;
  anatomyRig?: AnatomyVisualizationRig;
  orbitalRingOuter?: THREE.Mesh;
  orbitalRingInner?: THREE.Mesh;
  particles?: THREE.Points;
  stars?: THREE.Points;
  holoBaseRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  markers: Partial<Record<TwinMetricKey, TwinMarkerRig>>;
  hitTargets: THREE.Object3D[];
  categoryHotspots: Partial<Record<TwinCategoryId, TwinCategoryHotspotRig>>;
  categoryHitTargets: THREE.Object3D[];
  anatomicalOverlays: Partial<Record<TwinCategoryId, AnatomicalOverlayRig>>;
  zoneHighlights: ZoneHighlightRig[];
  applyAppearance: (appearance: AstronautAppearance) => void;
}

function createRoundedBoxGeometry(
  w: number,
  h: number,
  d: number,
  radius: number
): THREE.ExtrudeGeometry {
  const hw = Math.max(0.002, w / 2 - radius);
  const hh = Math.max(0.002, h / 2 - radius);
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh - radius);
  shape.lineTo(hw, -hh - radius);
  shape.absarc(hw, -hh, radius, -Math.PI / 2, 0, false);
  shape.lineTo(hw + radius, hh);
  shape.absarc(hw, hh, radius, 0, Math.PI / 2, false);
  shape.lineTo(-hw, hh + radius);
  shape.absarc(-hw, hh, radius, Math.PI / 2, Math.PI, false);
  shape.lineTo(-hw - radius, -hh);
  shape.absarc(-hw, -hh, radius, Math.PI, Math.PI * 1.5, false);

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.008, d - radius * 2),
    bevelEnabled: true,
    bevelThickness: radius,
    bevelSize: radius,
    bevelSegments: 3,
    curveSegments: 8,
  });
  geom.center();
  ensureUv2(geom);
  return geom;
}

function addMarker(
  parent: THREE.Object3D,
  id: TwinMetricKey,
  viewGroup: Exclude<TwinFocusView, 'overall'>,
  position: [number, number, number]
): TwinMarkerRig {
  const anchor = new THREE.Group();
  anchor.position.set(position[0], position[1], position[2]);
  anchor.name = `marker_anchor_${id}`;

  const ringGeom = new THREE.TorusGeometry(0.033, 0.005, 12, 32);
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.72,
    roughness: 0.3,
    metalness: 0.4,
    transparent: true,
    opacity: 0.92,
  });
  const ringMesh = new THREE.Mesh(ringGeom, ringMat);

  const coreGeom = new THREE.SphereGeometry(0.014, 16, 16);
  const coreMat = new THREE.MeshStandardMaterial({
    color: 0xe0f2fe,
    emissive: 0x7dd3fc,
    emissiveIntensity: 0.95,
    roughness: 0.25,
    metalness: 0.2,
  });
  const coreMesh = new THREE.Mesh(coreGeom, coreMat);

  const hitGeom = new THREE.SphereGeometry(0.115, 12, 12);
  const hitMat = new THREE.MeshBasicMaterial({
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const hitMesh = new THREE.Mesh(hitGeom, hitMat);
  hitMesh.userData.metricId = id;
  hitMesh.name = `marker_hit_${id}`;

  anchor.add(ringMesh, coreMesh, hitMesh);
  parent.add(anchor);

  return { id, viewGroup, anchor, ringMesh, coreMesh, hitMesh };
}

export function buildAstronautTwinScene(
  isSoftwareGl: boolean,
  options?: BuildAstronautSceneOptions
): AstronautTwinRig {
  const liteMode = Boolean(options?.liteMode);
  const appearance = options?.appearance ?? ASTRONAUT_APPEARANCES.crew1;

  const root = new THREE.Group();
  root.name = 'orbital_twin_root';

  // Procedural PBR textures (offline zero-404 guaranteed; 256px in liteMode for multi-card efficiency)
  const suitMaps = createSuitPbrMaps(liteMode ? 256 : 512);
  const bellowsMaps = createBellowsPbrMaps();
  const skinMaps = createSkinPbrMaps();
  const eyeIrisTex = createEyeIrisTexture();
  const plssScreenTex = createPlssDisplayTexture();
  const patchTex = createMissionPatchTexture(appearance.patchHex);
  const particleSpriteTex = liteMode
    ? null
    : createSoftGlowSpriteTexture('rgba(224, 242, 254, 0.95)', 'rgba(56, 189, 248, 0.26)');
  const shadowTex = createSoftGlowSpriteTexture(
    'rgba(2, 6, 14, 0.82)',
    'rgba(2, 6, 14, 0.24)'
  );

  // Calibrated Aerospace Materials
  const suitMainMat = new THREE.MeshPhysicalMaterial({
    color: 0xf1f5f9,
    map: suitMaps.map,
    normalMap: suitMaps.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: suitMaps.roughnessMap,
    roughness: 0.86,
    aoMap: suitMaps.aoMap,
    aoMapIntensity: 0.55,
    metalness: 0.04,
    sheen: 0.45,
    sheenRoughness: 0.65,
    sheenColor: new THREE.Color(0xdbeafe),
  });

  const suitHutMat = new THREE.MeshPhysicalMaterial({
    color: 0xf8fafc,
    map: suitMaps.map,
    normalMap: suitMaps.normalMap,
    normalScale: new THREE.Vector2(0.4, 0.4),
    roughness: 0.34,
    metalness: 0.08,
    clearcoat: 0.32,
    clearcoatRoughness: 0.28,
  });

  const suitSecondaryMat = new THREE.MeshStandardMaterial({
    color: appearance.secondaryHex,
    normalMap: suitMaps.normalMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughness: 0.66,
    metalness: 0.16,
  });

  const suitBellowsMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: bellowsMaps.map,
    normalMap: bellowsMaps.normalMap,
    normalScale: new THREE.Vector2(1.25, 1.25),
    roughnessMap: bellowsMaps.roughnessMap,
    roughness: 0.82,
    metalness: 0.14,
  });

  const titaniumMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.26,
    metalness: 0.86,
  });

  const darkAlloyMat = new THREE.MeshStandardMaterial({
    color: 0x1a2232,
    roughness: 0.36,
    metalness: 0.72,
  });

  const helmetLinerMat = new THREE.MeshStandardMaterial({
    color: 0x111827,
    roughness: 0.86,
    metalness: 0.05,
    side: THREE.DoubleSide,
  });

  const accentTrimMat = new THREE.MeshStandardMaterial({
    color: appearance.trimHex,
    emissive: appearance.trimHex,
    emissiveIntensity: 0.36,
    roughness: 0.35,
    metalness: 0.35,
  });

  const patchMat = new THREE.MeshStandardMaterial({
    map: patchTex,
    roughness: 0.55,
    metalness: 0.1,
    transparent: true,
    opacity: 1.0,
  });

  // Crystal-clear inner pressure shield (allows face inspection cleanly)
  const visorMaterial = new THREE.MeshPhysicalMaterial({
    color: 0xdbeafe,
    roughness: 0.05,
    metalness: 0.05,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  // Outer EVA sun-visor (pivots smoothly upward when visorOpen=true)
  const sunVisorMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x0f2744,
    emissive: 0x082f49,
    emissiveIntensity: 0.18,
    metalness: 0.35,
    roughness: 0.07,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    iridescence: 0.48,
    iridescenceIOR: 1.38,
    transparent: true,
    opacity: 0.58,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const chestScreenMaterial = new THREE.MeshStandardMaterial({
    map: plssScreenTex,
    emissive: 0x0ea5e9,
    emissiveMap: plssScreenTex,
    emissiveIntensity: 0.68,
    roughness: 0.24,
    metalness: 0.12,
    transparent: true,
    opacity: 1.0,
  });

  // --------------------------------------------------------------------------
  // 1. Minimal Aerospace Holographic Plinth + Orbital Depth Environment
  // --------------------------------------------------------------------------
  const platformGroup = new THREE.Group();
  platformGroup.name = 'holo_platform';

  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(0.92, 1.02, 0.055, 64),
    new THREE.MeshStandardMaterial({
      color: 0x0b111d,
      roughness: 0.36,
      metalness: 0.72,
    })
  );
  plinth.position.y = -0.028;
  plinth.receiveShadow = true;
  platformGroup.add(plinth);

  const plinthRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.92, 0.011, 14, 72),
    new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.28, metalness: 0.85 })
  );
  plinthRim.rotation.x = Math.PI / 2;
  plinthRim.position.y = 0.001;
  platformGroup.add(plinthRim);

  const holoBaseRing = new THREE.Mesh(
    new THREE.RingGeometry(0.68, 0.715, 72),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      depthWrite: false,
    })
  );
  holoBaseRing.rotation.x = -Math.PI / 2;
  holoBaseRing.position.y = 0.003;
  platformGroup.add(holoBaseRing);

  const innerScaleRing = new THREE.Mesh(
    new THREE.RingGeometry(0.45, 0.462, 64),
    new THREE.MeshBasicMaterial({
      color: 0x7dd3fc,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      depthWrite: false,
    })
  );
  innerScaleRing.rotation.x = -Math.PI / 2;
  innerScaleRing.position.y = 0.0035;
  platformGroup.add(innerScaleRing);

  const shadowPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(1.15, 1.15),
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    })
  );
  shadowPlane.rotation.x = -Math.PI / 2;
  shadowPlane.position.y = 0.0025;
  platformGroup.add(shadowPlane);
  root.add(platformGroup);

  const haloTex = createSoftGlowSpriteTexture(
    'rgba(30, 58, 95, 0.42)',
    'rgba(14, 30, 56, 0.14)'
  );
  const backdropHalo = new THREE.Mesh(
    new THREE.PlaneGeometry(4.4, 4.4),
    new THREE.MeshBasicMaterial({
      map: haloTex,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    })
  );
  backdropHalo.position.set(0, 1.05, -1.35);
  root.add(backdropHalo);

  let orbitalRingOuter: THREE.Mesh | undefined;
  let orbitalRingInner: THREE.Mesh | undefined;
  let particles: THREE.Points | undefined;
  let stars: THREE.Points | undefined;

  if (!liteMode && particleSpriteTex) {
    orbitalRingOuter = new THREE.Mesh(
      new THREE.TorusGeometry(1.62, 0.004, 10, 128),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.22 })
    );
    orbitalRingOuter.position.set(0, 1.04, 0);
    orbitalRingOuter.rotation.set(Math.PI * 0.42, 0.18, 0.1);
    root.add(orbitalRingOuter);

    orbitalRingInner = new THREE.Mesh(
      new THREE.TorusGeometry(1.26, 0.0034, 10, 104),
      new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.18 })
    );
    orbitalRingInner.position.set(0, 1.06, 0);
    orbitalRingInner.rotation.set(Math.PI * 0.56, -0.22, -0.08);
    root.add(orbitalRingInner);

    const orbitalMeridian = new THREE.Mesh(
      new THREE.TorusGeometry(1.44, 0.0024, 8, 112),
      new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.11 })
    );
    orbitalMeridian.position.set(0, 1.04, 0);
    orbitalMeridian.rotation.set(Math.PI * 0.25, -0.45, 0.35);
    root.add(orbitalMeridian);

    // Calibrated orbital particles & starfield
    const particleCount = isSoftwareGl ? 60 : 105;
    const pPositions = new Float32Array(particleCount * 3);
    for (let i = 0; i < particleCount; i++) {
      const angle = (i / particleCount) * Math.PI * 2 * 2.3 + (i % 7) * 0.2;
      const radius = 0.95 + ((i * 37) % 100) / 85;
      pPositions[i * 3] = Math.cos(angle) * radius;
      pPositions[i * 3 + 1] = 0.15 + ((i * 53) % 100) / 52;
      pPositions[i * 3 + 2] = Math.sin(angle) * radius;
    }
    const particleGeom = new THREE.BufferGeometry();
    particleGeom.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    particles = new THREE.Points(
      particleGeom,
      new THREE.PointsMaterial({
        color: 0x7dd3fc,
        map: particleSpriteTex,
        size: 0.04,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    root.add(particles);

    const starCount = isSoftwareGl ? 90 : 175;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = ((i * 73) % 360) * (Math.PI / 180);
      const phi = (((i * 41) % 140) + 20) * (Math.PI / 180);
      const r = 9.5 + (i % 9) * 0.85;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi) + 1.1;
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeom = new THREE.BufferGeometry();
    starGeom.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    stars = new THREE.Points(
      starGeom,
      new THREE.PointsMaterial({
        color: 0xcbd5e1,
        map: particleSpriteTex,
        size: 0.07,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      })
    );
    root.add(stars);
  }

  // --------------------------------------------------------------------------
  // 2. Proportional Humanoid Astronaut Root (1.76m Tall, Feet Grounded y = 0.0)
  // --------------------------------------------------------------------------
  const astronautGroup = new THREE.Group();
  astronautGroup.name = 'astronaut_root';
  root.add(astronautGroup);

  const suitRoot = new THREE.Group();
  suitRoot.name = 'spacesuit_shell';
  astronautGroup.add(suitRoot);

  const upperTorsoGroup = new THREE.Group();
  upperTorsoGroup.position.set(0, 0.98, 0);
  astronautGroup.add(upperTorsoGroup);

  const chestBreathingGroup = new THREE.Group();
  chestBreathingGroup.name = 'chest_breathing_group';
  upperTorsoGroup.add(chestBreathingGroup);

  const suitUpperTorsoGroup = new THREE.Group();
  upperTorsoGroup.add(suitUpperTorsoGroup);
  suitUpperTorsoGroup.position.set(0, 0, 0);

  // --- Sculpted Suit Pelvis & Waist Bearing Assembly ---
  const pelvisGroup = new THREE.Group();
  pelvisGroup.position.set(0, 0.9, 0);
  astronautGroup.add(pelvisGroup);

  const suitPelvisGeom = createLoftedGeometry(
    [
      { y: 0.78, rx: 0.145, rz: 0.11, superPow: 2.2 },
      { y: 0.86, rx: 0.184, rz: 0.144, superPow: 2.3 },
      { y: 0.95, rx: 0.178, rz: 0.138, superPow: 2.3 },
      { y: 1.03, rx: 0.168, rz: 0.128, superPow: 2.2 },
    ],
    32,
    18,
    (t, angle) => {
      // Natural fabric compression creases near hip/waist flex zone
      const crease = Math.sin(t * Math.PI * 5 + Math.cos(angle) * 1.4) * 0.0028;
      return { dr: crease };
    }
  );
  const suitPelvis = new THREE.Mesh(suitPelvisGeom, suitMainMat);
  suitPelvis.castShadow = true;
  suitPelvis.receiveShadow = true;
  suitRoot.add(suitPelvis);

  // Waist pleated bellows & titanium disconnect ring
  const waistBellows = new THREE.Mesh(
    new THREE.CylinderGeometry(0.168, 0.172, 0.068, 32),
    suitBellowsMat
  );
  waistBellows.scale.set(1.06, 1, 0.8);
  waistBellows.position.set(0, 1.005, 0);
  suitRoot.add(waistBellows);

  const waistRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.172, 0.014, 12, 36),
    titaniumMat
  );
  waistRing.rotation.x = Math.PI / 2;
  waistRing.scale.set(1.08, 0.82, 1);
  waistRing.position.set(0, 1.038, 0);
  waistRing.castShadow = true;
  suitRoot.add(waistRing);

  const beltBuckle = new THREE.Mesh(
    createRoundedBoxGeometry(0.088, 0.048, 0.036, 0.008),
    darkAlloyMat
  );
  beltBuckle.position.set(0, 1.005, 0.142);
  suitRoot.add(beltBuckle);

  // --- Sculpted Proportional Suit Legs, Pleated Knees & Contoured EVA Boots ---
  ([-1, 1] as const).forEach((side) => {
    const legRoot = new THREE.Group();
    legRoot.name = `suit_leg_${side < 0 ? 'left' : 'right'}`;
    suitRoot.add(legRoot);

    // Thigh pressure garment with tailored seam taper
    const thighGeom = createLoftedGeometry(
      [
        { y: 0.52, cx: side * 0.105, cz: 0.006, rx: 0.072, rz: 0.074 },
        { y: 0.64, cx: side * 0.104, cz: 0.008, rx: 0.082, rz: 0.084, frontBias: 0.006 },
        { y: 0.77, cx: side * 0.101, cz: 0.004, rx: 0.091, rz: 0.092 },
        { y: 0.87, cx: side * 0.096, cz: 0.0, rx: 0.094, rz: 0.094 },
      ],
      24,
      16,
      (t, angle) => ({ dr: Math.sin(t * Math.PI * 6 + angle) * 0.0022 })
    );
    const thigh = new THREE.Mesh(thighGeom, suitMainMat);
    thigh.castShadow = true;
    thigh.receiveShadow = true;
    legRoot.add(thigh);

    // Thigh utility pocket / restraint strap
    const thighStrap = new THREE.Mesh(
      new THREE.TorusGeometry(0.085, 0.007, 8, 24),
      suitSecondaryMat
    );
    thighStrap.rotation.x = Math.PI / 2;
    thighStrap.position.set(side * 0.103, 0.66, 0.006);
    legRoot.add(thighStrap);

    // Pleated knee pressure bellows + articulated knee guard
    const kneeBellows = new THREE.Mesh(
      new THREE.CylinderGeometry(0.071, 0.07, 0.075, 22),
      suitBellowsMat
    );
    kneeBellows.position.set(side * 0.105, 0.485, 0.008);
    kneeBellows.castShadow = true;
    legRoot.add(kneeBellows);

    const kneePad = new THREE.Mesh(
      createRoundedBoxGeometry(0.095, 0.082, 0.032, 0.012),
      suitSecondaryMat
    );
    kneePad.position.set(side * 0.105, 0.485, 0.072);
    legRoot.add(kneePad);

    // Lower leg / calf softgoods
    const calfGeom = createLoftedGeometry(
      [
        { y: 0.13, cx: side * 0.108, cz: -0.002, rx: 0.06, rz: 0.062 },
        { y: 0.25, cx: side * 0.107, cz: -0.006, rx: 0.069, rz: 0.072 },
        { y: 0.36, cx: side * 0.106, cz: 0.0, rx: 0.072, rz: 0.074 },
        { y: 0.45, cx: side * 0.105, cz: 0.006, rx: 0.071, rz: 0.071 },
      ],
      24,
      16,
      (t, angle) => ({ dr: Math.sin(t * Math.PI * 5 - angle) * 0.002 })
    );
    const calf = new THREE.Mesh(calfGeom, suitMainMat);
    calf.castShadow = true;
    calf.receiveShadow = true;
    legRoot.add(calf);

    // Titanium ankle disconnect ring
    const ankleRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.064, 0.009, 10, 24),
      titaniumMat
    );
    ankleRing.rotation.x = Math.PI / 2;
    ankleRing.position.set(side * 0.108, 0.125, 0.0);
    legRoot.add(ankleRing);

    // Contoured Multi-Part EVA Boot (resting flat at y = 0.0)
    const bootUpperGeom = createLoftedGeometry(
      [
        { y: 0.022, cx: side * 0.108, cz: 0.038, rx: 0.056, rz: 0.124, superPow: 2.5 },
        { y: 0.064, cx: side * 0.108, cz: 0.024, rx: 0.055, rz: 0.098, superPow: 2.4 },
        { y: 0.118, cx: side * 0.108, cz: 0.002, rx: 0.058, rz: 0.064, superPow: 2.1 },
      ],
      22,
      10
    );
    const bootUpper = new THREE.Mesh(bootUpperGeom, suitSecondaryMat);
    bootUpper.castShadow = true;
    bootUpper.receiveShadow = true;
    legRoot.add(bootUpper);

    const bootToeCap = new THREE.Mesh(
      createRoundedBoxGeometry(0.092, 0.044, 0.065, 0.015),
      darkAlloyMat
    );
    bootToeCap.position.set(side * 0.108, 0.042, 0.125);
    legRoot.add(bootToeCap);

    const bootSole = new THREE.Mesh(
      createRoundedBoxGeometry(0.118, 0.024, 0.258, 0.007),
      darkAlloyMat
    );
    bootSole.position.set(side * 0.108, 0.012, 0.042);
    bootSole.receiveShadow = true;
    legRoot.add(bootSole);
  });

  // --- Sculpted Hard Upper Torso (HUT) & Soft Abdominal Suit Liner ---
  const suitTorsoGeom = createLoftedGeometry(
    [
      { y: 0.055, rx: 0.168, rz: 0.125, superPow: 2.2 },
      { y: 0.16, rx: 0.178, rz: 0.132, frontBias: 0.01, superPow: 2.3 },
      { y: 0.30, rx: 0.198, rz: 0.144, frontBias: 0.022, superPow: 2.45 },
      { y: 0.42, rx: 0.205, rz: 0.136, frontBias: 0.012, superPow: 2.4 },
      { y: 0.505, rx: 0.135, rz: 0.112, superPow: 2.0 },
    ],
    36,
    24,
    (t, angle) => {
      // Subtle seam folds along lower abdominal softgoods (t < 0.42)
      if (t < 0.42) {
        return { dr: Math.sin(t * Math.PI * 10 + angle * 2) * 0.0022 };
      }
      return {};
    }
  );
  const suitTorsoMesh = new THREE.Mesh(suitTorsoGeom, suitHutMat);
  suitTorsoMesh.castShadow = true;
  suitTorsoMesh.receiveShadow = true;
  suitUpperTorsoGroup.add(suitTorsoMesh);

  // Subtle cyan mission interface seam piping across upper chest & collar ring
  const chestAccentBand = new THREE.Mesh(
    new THREE.TorusGeometry(0.175, 0.0038, 8, 36, Math.PI * 0.72),
    accentTrimMat
  );
  chestAccentBand.position.set(0, 0.425, 0.032);
  chestAccentBand.rotation.set(Math.PI * 0.56, 0, Math.PI * 0.14);
  suitUpperTorsoGroup.add(chestAccentBand);

  // Mission insignia patch on left chest/upper arm
  const chestPatch = new THREE.Mesh(
    new THREE.CircleGeometry(0.032, 24),
    patchMat
  );
  chestPatch.position.set(0.118, 0.365, 0.142);
  chestPatch.rotation.set(-0.18, 0.48, 0);
  suitUpperTorsoGroup.add(chestPatch);

  // Chest Display & Control Module (DCM)
  const dcmGroup = new THREE.Group();
  dcmGroup.position.set(0, 0.26, 0.168);
  dcmGroup.rotation.x = -0.09;

  const dcmHousing = new THREE.Mesh(
    createRoundedBoxGeometry(0.182, 0.136, 0.056, 0.014),
    darkAlloyMat
  );
  dcmHousing.castShadow = true;
  dcmGroup.add(dcmHousing);

  const dcmBezel = new THREE.Mesh(
    createRoundedBoxGeometry(0.142, 0.092, 0.012, 0.006),
    titaniumMat
  );
  dcmBezel.position.set(0, 0.008, 0.026);
  dcmGroup.add(dcmBezel);

  const dcmScreen = new THREE.Mesh(
    new THREE.PlaneGeometry(0.124, 0.074),
    chestScreenMaterial
  );
  dcmScreen.position.set(0, 0.008, 0.034);
  dcmGroup.add(dcmScreen);

  // Physical tactile control dials on lower DCM edge
  ([-0.048, 0, 0.048] as const).forEach((dx) => {
    const dial = new THREE.Mesh(
      new THREE.CylinderGeometry(0.009, 0.009, 0.014, 12),
      titaniumMat
    );
    dial.rotation.x = Math.PI / 2;
    dial.position.set(dx, -0.046, 0.028);
    dcmGroup.add(dial);
  });
  suitUpperTorsoGroup.add(dcmGroup);

  // Dorsal PLSS Life-Support Backpack + Umbilical Cooling Hoses
  const plssGroup = new THREE.Group();
  plssGroup.position.set(0, 0.28, -0.2);

  const plssShell = new THREE.Mesh(
    createRoundedBoxGeometry(0.32, 0.44, 0.16, 0.028),
    suitHutMat
  );
  plssShell.castShadow = true;
  plssShell.receiveShadow = true;
  plssGroup.add(plssShell);

  const plssCore = new THREE.Mesh(
    createRoundedBoxGeometry(0.22, 0.31, 0.036, 0.012),
    suitSecondaryMat
  );
  plssCore.position.set(0, 0.0, -0.074);
  plssGroup.add(plssCore);

  ([-0.07, 0.07] as const).forEach((tx) => {
    const tank = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.034, 0.2, 6, 16),
      titaniumMat
    );
    tank.position.set(tx, -0.01, -0.088);
    plssGroup.add(tank);

    // Lower cooling umbilical hose curving from PLSS around waist to HUT
    const hoseCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(tx * 1.6, -0.17, -0.02),
      new THREE.Vector3(tx * 2.55, -0.18, 0.12),
      new THREE.Vector3(tx * 1.4, -0.13, 0.31),
    ]);
    const hose = new THREE.Mesh(
      new THREE.TubeGeometry(hoseCurve, 18, 0.013, 10, false),
      suitSecondaryMat
    );
    plssGroup.add(hose);
  });

  const antennaMast = new THREE.Mesh(
    new THREE.CylinderGeometry(0.005, 0.007, 0.2, 10),
    titaniumMat
  );
  antennaMast.position.set(0.12, 0.3, -0.02);
  const antennaTip = new THREE.Mesh(new THREE.SphereGeometry(0.011, 12, 10), accentTrimMat);
  antennaTip.position.set(0.12, 0.4, -0.02);
  plssGroup.add(antennaMast, antennaTip);
  suitUpperTorsoGroup.add(plssGroup);

  // --- Articulated Proportional Arms & 5-Finger EVA Gloves ---
  const leftForearmGroup = new THREE.Group();
  leftForearmGroup.name = 'left_forearm_anchor_group';
  // Left forearm anchor group sits inside upperTorsoGroup so wrist sensor & watch move together
  upperTorsoGroup.add(leftForearmGroup);
  leftForearmGroup.position.set(-0.222, 0.43, 0);

  ([-1, 1] as const).forEach((side) => {
    const armGroup = new THREE.Group();
    armGroup.position.set(side * 0.222, 0.43, 0);

    // Shoulder scye bearing ring
    const shoulderRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.068, 0.011, 12, 24),
      titaniumMat
    );
    shoulderRing.rotation.y = Math.PI / 2;
    shoulderRing.rotation.x = side * 0.24;
    armGroup.add(shoulderRing);

    // Pleated shoulder bellows
    const shoulderBellows = new THREE.Mesh(
      new THREE.SphereGeometry(0.069, 20, 16),
      suitBellowsMat
    );
    shoulderBellows.castShadow = true;
    armGroup.add(shoulderBellows);

    const upperArmGroup = new THREE.Group();
    upperArmGroup.rotation.z = side * 0.17;
    upperArmGroup.rotation.x = -0.05;
    armGroup.add(upperArmGroup);

    const upperArmGeom = createLoftedGeometry(
      [
        { y: -0.26, rx: 0.053, rz: 0.052 },
        { y: -0.15, rx: 0.062, rz: 0.061 },
        { y: -0.03, rx: 0.065, rz: 0.064 },
      ],
      22,
      14,
      (t, angle) => ({ dr: Math.sin(t * Math.PI * 6 + angle) * 0.002 })
    );
    const upperArm = new THREE.Mesh(upperArmGeom, suitMainMat);
    upperArm.castShadow = true;
    upperArmGroup.add(upperArm);

    const elbowBellows = new THREE.Mesh(
      new THREE.CylinderGeometry(0.053, 0.052, 0.05, 18),
      suitBellowsMat
    );
    elbowBellows.position.set(0, -0.275, 0);
    upperArmGroup.add(elbowBellows);

    const forearmGroup = new THREE.Group();
    forearmGroup.position.set(0, -0.29, 0);
    forearmGroup.rotation.x = -0.26;
    forearmGroup.rotation.z = -side * 0.06;
    upperArmGroup.add(forearmGroup);

    const forearmGeom = createLoftedGeometry(
      [
        { y: -0.22, rx: 0.044, rz: 0.041 },
        { y: -0.12, rx: 0.052, rz: 0.05 },
        { y: -0.01, rx: 0.054, rz: 0.052 },
      ],
      20,
      14,
      (t, angle) => ({ dr: Math.sin(t * Math.PI * 5 - angle) * 0.0018 })
    );
    const forearm = new THREE.Mesh(forearmGeom, suitMainMat);
    forearm.castShadow = true;
    forearmGroup.add(forearm);

    const wristRing = new THREE.Mesh(
      new THREE.TorusGeometry(0.045, 0.0085, 10, 22),
      titaniumMat
    );
    wristRing.rotation.x = Math.PI / 2;
    wristRing.position.set(0, -0.225, 0);
    forearmGroup.add(wristRing);

    // Biometric wrist thermistor watch on left forearm
    if (side === -1) {
      const watchBand = new THREE.Mesh(
        new THREE.CylinderGeometry(0.052, 0.052, 0.032, 20),
        darkAlloyMat
      );
      watchBand.position.set(0, -0.185, 0);
      forearmGroup.add(watchBand);

      const watchBezel = new THREE.Mesh(
        createRoundedBoxGeometry(0.036, 0.028, 0.014, 0.004),
        accentTrimMat
      );
      watchBezel.position.set(-0.036, -0.185, 0.028);
      watchBezel.rotation.y = -0.68;
      forearmGroup.add(watchBezel);

      // Mirror left forearm transform into astronaut-rig leftForearmGroup for attached markers
      leftForearmGroup.rotation.set(
        upperArmGroup.rotation.x,
        upperArmGroup.rotation.y,
        upperArmGroup.rotation.z
      );
    }

    // Articulated 5-Finger EVA Glove
    const glove = createArticulatedHand(side, true, suitSecondaryMat, darkAlloyMat, titaniumMat);
    glove.position.set(0, -0.236, 0.004);
    glove.rotation.y = side * 0.14;
    forearmGroup.add(glove);

    suitUpperTorsoGroup.add(armGroup);
  });

  // --------------------------------------------------------------------------
  // 3. Sculpted Human Head & Openable / Clear-Visor Helmet Assembly
  // --------------------------------------------------------------------------
  const neckCollar = new THREE.Mesh(
    new THREE.TorusGeometry(0.118, 0.017, 14, 36),
    titaniumMat
  );
  neckCollar.rotation.x = Math.PI / 2;
  neckCollar.position.set(0, 0.515, 0.006);
  neckCollar.castShadow = true;
  suitUpperTorsoGroup.add(neckCollar);

  // Head pivot sits at anatomical C1/occipital hinge (y = 0.98 + 0.58 = 1.56)
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.58, 0.004);
  upperTorsoGroup.add(headGroup);

  // Realistic human head + face + eyes + ears + Snoopy cap inside the helmet!
  const humanHeadRig = createSculptedHumanHead(skinMaps, eyeIrisTex, false, {
    hairColor: appearance.hairColor,
    skinTint: appearance.skinTint,
  });
  headGroup.add(humanHeadRig.group);

  // Helmet Shell Group attached to headGroup (or follows subtle head turn)
  const helmetGroup = new THREE.Group();
  helmetGroup.name = 'eva_helmet';
  helmetGroup.position.set(0, 0.068, -0.004);
  headGroup.add(helmetGroup);

  // Rear & Side Pressure Helmet Shell (wide open front face aperture across +Z!)
  const helmetOuterShell = new THREE.Mesh(
    new THREE.SphereGeometry(0.148, 36, 26, 0.76 * Math.PI, 1.48 * Math.PI, 0.05 * Math.PI, 0.84 * Math.PI),
    suitHutMat
  );
  helmetOuterShell.scale.set(0.96, 1.04, 1.04);
  helmetOuterShell.castShadow = true;
  helmetOuterShell.receiveShadow = true;
  helmetGroup.add(helmetOuterShell);

  // Inner dark acoustic liner shell inside the rear dome
  const helmetInnerLiner = new THREE.Mesh(
    new THREE.SphereGeometry(0.139, 30, 22, 0.78 * Math.PI, 1.44 * Math.PI, 0.08 * Math.PI, 0.78 * Math.PI),
    helmetLinerMat
  );
  helmetInnerLiner.scale.set(0.96, 1.04, 1.04);
  helmetGroup.add(helmetInnerLiner);

  // Upper Crown Helmet Hood over forehead (leaving face cleanly framed)
  const helmetBrowHood = new THREE.Mesh(
    new THREE.SphereGeometry(0.148, 32, 16, 0.22 * Math.PI, 0.56 * Math.PI, 0.04 * Math.PI, 0.25 * Math.PI),
    suitHutMat
  );
  helmetBrowHood.scale.set(0.96, 1.04, 1.04);
  helmetBrowHood.castShadow = true;
  helmetGroup.add(helmetBrowHood);

  // Contoured Visor Frame Rim encircling the face opening
  const visorFrameRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.118, 0.0095, 12, 36),
    darkAlloyMat
  );
  visorFrameRim.position.set(0, -0.002, 0.082);
  visorFrameRim.scale.set(0.98, 1.08, 0.85);
  helmetGroup.add(visorFrameRim);

  // Side helmet comms & floodlight pods
  ([-1, 1] as const).forEach((side) => {
    const commsPod = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.035, 0.026, 18),
      titaniumMat
    );
    commsPod.rotation.z = Math.PI / 2;
    commsPod.position.set(side * 0.142, -0.01, -0.012);
    helmetGroup.add(commsPod);

    const lampHousing = new THREE.Mesh(
      createRoundedBoxGeometry(0.024, 0.032, 0.044, 0.005),
      darkAlloyMat
    );
    lampHousing.position.set(side * 0.128, 0.068, 0.025);
    lampHousing.rotation.y = side * -0.25;
    helmetGroup.add(lampHousing);
  });

  // Crystal-clear inner polycarbonate pressure bubble (keeps face completely visible)
  const innerClearVisor = new THREE.Mesh(
    new THREE.SphereGeometry(0.141, 32, 24, 0.24 * Math.PI, 0.52 * Math.PI, 0.24 * Math.PI, 0.58 * Math.PI),
    visorMaterial
  );
  innerClearVisor.scale.set(0.95, 1.02, 1.04);
  helmetGroup.add(innerClearVisor);

  // Pivoting Outer Tinted Sun-Visor (rotates smoothly up to open / down to close)
  const visorPivot = new THREE.Group();
  visorPivot.name = 'sun_visor_pivot';
  visorPivot.position.set(0, 0.01, -0.005);
  helmetGroup.add(visorPivot);

  const sunVisorDome = new THREE.Mesh(
    new THREE.SphereGeometry(0.152, 32, 24, 0.22 * Math.PI, 0.56 * Math.PI, 0.23 * Math.PI, 0.58 * Math.PI),
    sunVisorMaterial
  );
  sunVisorDome.scale.set(0.96, 1.03, 1.05);
  visorPivot.add(sunVisorDome);

  const sunVisorTopRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.148, 0.006, 8, 28, Math.PI * 0.58),
    titaniumMat
  );
  sunVisorTopRim.rotation.set(Math.PI * 0.36, 0, Math.PI * 0.21);
  sunVisorTopRim.position.set(0, 0.088, 0.045);
  visorPivot.add(sunVisorTopRim);

  // --------------------------------------------------------------------------
  // 4. Anatomical Silhouette + 4 Internal Scientific Systems (skipped in liteMode)
  // --------------------------------------------------------------------------
  let anatomyRig: AnatomyVisualizationRig | undefined;
  let anatomyRoot: THREE.Group | undefined;
  let anatomicalOverlays: Partial<Record<TwinCategoryId, AnatomicalOverlayRig>> = {};
  const zoneHighlights: ZoneHighlightRig[] = [];
  let markers: Partial<Record<TwinMetricKey, TwinMarkerRig>> = {};
  let hitTargets: THREE.Object3D[] = [];
  let categoryHotspots: Partial<Record<TwinCategoryId, TwinCategoryHotspotRig>> = {};
  let categoryHitTargets: THREE.Object3D[] = [];

  if (!liteMode) {
    anatomyRig = createAnatomicalHumanFigure(skinMaps, eyeIrisTex);
    anatomyRoot = anatomyRig.shellGroup;
    astronautGroup.add(anatomyRoot);

    Object.values(anatomyRig.systems).forEach((sys) => {
      astronautGroup.add(sys.group);
    });

    anatomicalOverlays = {
      cardiovascular: {
        group: anatomyRig.systems.cardiovascular.group,
        materials: anatomyRig.systems.cardiovascular.materials,
        heartBeacon: anatomyRig.heartOrganGroup,
      },
      sleep: {
        group: anatomyRig.systems.sleep.group,
        materials: anatomyRig.systems.sleep.materials,
      },
      bone: {
        group: anatomyRig.systems.bone.group,
        materials: anatomyRig.systems.bone.materials,
      },
      immune: {
        group: anatomyRig.systems.immune.group,
        materials: anatomyRig.systems.immune.materials,
      },
    };

    const createZoneRing = (
      viewGroup: Exclude<TwinFocusView, 'overall'>,
      radius: number,
      y: number,
      z: number,
      rotX: number,
      rotZ = 0
    ): ZoneHighlightRig => {
      const mesh = new THREE.Mesh(
        new THREE.TorusGeometry(radius, 0.005, 10, 48),
        new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: 0x38bdf8,
          emissiveIntensity: 0.85,
          transparent: true,
          opacity: 0.0,
          roughness: 0.3,
          metalness: 0.2,
        })
      );
      mesh.position.set(0, y, z);
      mesh.rotation.set(rotX, 0, rotZ);
      astronautGroup.add(mesh);
      return { viewGroup, mesh };
    };

    zoneHighlights.push(
      createZoneRing('cardiovascular', 0.235, 1.28, 0.02, Math.PI * 0.48),
      createZoneRing('sleep', 0.205, 1.63, 0.02, Math.PI * 0.52),
      createZoneRing('activity', 0.24, 0.96, 0.0, Math.PI * 0.5),
      createZoneRing('bone', 0.22, 0.88, 0.01, Math.PI * 0.5),
      createZoneRing('immune', 0.245, 1.24, 0.01, Math.PI * 0.48)
    );

    const tempRingMesh = new THREE.Mesh(
      new THREE.TorusGeometry(0.075, 0.0045, 10, 32),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.85,
        transparent: true,
        opacity: 0.0,
        roughness: 0.3,
        metalness: 0.2,
      })
    );
    tempRingMesh.position.set(-0.34, 0.95, 0.08);
    tempRingMesh.rotation.set(Math.PI * 0.35, 0.15, -0.28);
    astronautGroup.add(tempRingMesh);
    zoneHighlights.push({ viewGroup: 'temperature', mesh: tempRingMesh });

    // --------------------------------------------------------------------------
    // 5. Parented Biometric Anchors & Category Hotspots (Body-Locked During Motion)
    // --------------------------------------------------------------------------
    markers = {
      resting_hr: addMarker(chestBreathingGroup, 'resting_hr', 'cardiovascular', [0.11, 0.34, 0.19]),
      hrv_rmssd: addMarker(chestBreathingGroup, 'hrv_rmssd', 'cardiovascular', [-0.11, 0.23, 0.18]),
      sleep_duration: addMarker(headGroup, 'sleep_duration', 'sleep', [0.14, 0.11, 0.09]),
      sleep_timing: addMarker(headGroup, 'sleep_timing', 'sleep', [-0.14, 0.09, 0.09]),
      activity: addMarker(pelvisGroup, 'activity', 'activity', [0.18, 0.08, 0.13]),
      skin_temp_dev: addMarker(leftForearmGroup, 'skin_temp_dev', 'temperature', [-0.11, -0.46, 0.09]),
    };
    hitTargets = Object.values(markers).map((m) => m.hitMesh);

    const addCategoryHotspot = (
      parent: THREE.Object3D,
      id: TwinCategoryId,
      position: [number, number, number]
    ): TwinCategoryHotspotRig => {
      const anchor = new THREE.Group();
      anchor.position.set(position[0], position[1], position[2]);
      anchor.name = `cat_anchor_${id}`;

      const ringMesh = new THREE.Mesh(
        new THREE.TorusGeometry(0.04, 0.006, 12, 36),
        new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: 0x38bdf8,
          emissiveIntensity: 0.85,
          roughness: 0.28,
          metalness: 0.35,
          transparent: true,
          opacity: 0.92,
        })
      );
      const coreMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.017, 16, 16),
        new THREE.MeshStandardMaterial({
          color: 0xe0f2fe,
          emissive: 0x7dd3fc,
          emissiveIntensity: 1.0,
          roughness: 0.25,
          metalness: 0.2,
        })
      );
      const hitMesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.13, 12, 12),
        new THREE.MeshBasicMaterial({
          transparent: true,
          opacity: 0,
          depthWrite: false,
        })
      );
      hitMesh.userData.categoryId = id;
      hitMesh.name = `cat_hit_${id}`;

      anchor.add(ringMesh, coreMesh, hitMesh);
      parent.add(anchor);
      return { id, anchor, ringMesh, coreMesh, hitMesh };
    };

    categoryHotspots = {
      cardiovascular: addCategoryHotspot(chestBreathingGroup, 'cardiovascular', [0.035, 0.31, 0.21]),
      sleep: addCategoryHotspot(headGroup, 'sleep', [0.0, 0.14, 0.14]),
      bone: addCategoryHotspot(astronautGroup, 'bone', [0.11, 0.68, 0.12]),
      immune: addCategoryHotspot(leftForearmGroup, 'immune', [-0.09, -0.4, 0.1]),
    };
    categoryHitTargets = Object.values(categoryHotspots).map((c) => c.hitMesh);
  }

  const suitFadeMaterials: AstronautTwinRig['suitFadeMaterials'] = [];
  const seenFadeMats = new Set<THREE.Material>();
  const registerFadeGroup = (obj: THREE.Object3D) => {
    obj.traverse((child) => {
      const m = (child as THREE.Mesh).material;
      if (!m) return;
      const list = Array.isArray(m) ? m : [m];
      list.forEach((mat) => {
        if (!seenFadeMats.has(mat)) {
          seenFadeMats.add(mat);
          suitFadeMaterials.push({
            mat,
            baseOpacity: mat.opacity,
            baseTransparent: mat.transparent,
            baseDepthWrite: mat.depthWrite,
          });
        }
      });
    });
  };
  registerFadeGroup(suitRoot);
  registerFadeGroup(suitUpperTorsoGroup);
  registerFadeGroup(helmetGroup);
  registerFadeGroup(humanHeadRig.group);

  // Store synced sub-group refs so AstronautTwinCanvas hides all suit layers cleanly in Anatomy Mode
  suitRoot.userData.suitUpperTorsoGroup = suitUpperTorsoGroup;
  suitRoot.userData.helmetGroup = helmetGroup;
  suitRoot.userData.humanHeadGroup = humanHeadRig.group;

  const applyAppearance = (next: AstronautAppearance) => {
    accentTrimMat.color.setHex(next.trimHex);
    accentTrimMat.emissive.setHex(next.trimHex);
    suitSecondaryMat.color.setHex(next.secondaryHex);
    humanHeadRig.skinMaterial.color.setHex(next.skinTint);
    const hairMat = humanHeadRig.extraMaterials[2] as THREE.MeshStandardMaterial | undefined;
    if (hairMat?.color) {
      hairMat.color.setHex(next.hairColor);
    }
    const prevTex = patchMat.map;
    patchMat.map = createMissionPatchTexture(next.patchHex);
    patchMat.needsUpdate = true;
    prevTex?.dispose();
  };

  return {
    root,
    astronautGroup,
    suitRoot,
    anatomyRoot,
    headGroup,
    upperTorsoGroup,
    chestBreathingGroup,
    leftForearmGroup,
    visorPivot,
    visorMaterial,
    sunVisorMaterial,
    chestScreenMaterial,
    suitFadeMaterials,
    anatomyRig,
    orbitalRingOuter,
    orbitalRingInner,
    particles,
    stars,
    holoBaseRing,
    markers,
    hitTargets,
    categoryHotspots,
    categoryHitTargets,
    anatomicalOverlays,
    zoneHighlights,
    applyAppearance,
  };
}

export function disposeObjectTree(root: THREE.Object3D): void {
  const textures = new Set<THREE.Texture>();
  const materials = new Set<THREE.Material>();
  const geometries = new Set<THREE.BufferGeometry>();

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    if (mesh.material) {
      const matList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of matList) {
        materials.add(m);
        const std = m as THREE.MeshStandardMaterial;
        if (std.map) textures.add(std.map);
        if (std.emissiveMap) textures.add(std.emissiveMap);
        if (std.roughnessMap) textures.add(std.roughnessMap);
        if (std.normalMap) textures.add(std.normalMap);
        if (std.aoMap) textures.add(std.aoMap);
        if (std.metalnessMap) textures.add(std.metalnessMap);
        if (std.bumpMap) textures.add(std.bumpMap);
        if (std.alphaMap) textures.add(std.alphaMap);
      }
    }
  });

  textures.forEach((t) => t.dispose());
  materials.forEach((m) => m.dispose());
  geometries.forEach((g) => g.dispose());
}
