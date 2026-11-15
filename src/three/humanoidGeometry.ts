import * as THREE from 'three';
import type { TwinCategoryId } from './twinModel';
import type { SkinPbrMaps } from './proceduralTextures';

export interface LoftStation {
  y: number;
  cx?: number;
  cz?: number;
  rx: number;
  rz: number;
  /** Optional anterior (+) / posterior (-) contour bias */
  frontBias?: number;
  /** Optional lateral contour power (2 = ellipse, 2.5 = squared-organic torso/boot) */
  superPow?: number;
}

export type LoftModulatorFn = (
  t: number,
  angle: number,
  y: number
) => { dr?: number; dx?: number; dz?: number };

/**
 * Generates a watertight, smooth-shaded anatomical mesh by lofting Catmull-Rom
 * interpolated cross-sectional ellipses/superellipses with uv + uv2 (for aoMap).
 */
export function createLoftedGeometry(
  stations: LoftStation[],
  radialSegs = 28,
  heightSegs = 24,
  modulator?: LoftModulatorFn,
  capEnds = true
): THREE.BufferGeometry {
  const n = stations.length;
  const ys = stations.map((s) => new THREE.Vector3(s.cx ?? 0, s.y, s.cz ?? 0));
  const dims = stations.map((s) => new THREE.Vector3(s.rx, s.rz, s.frontBias ?? 0));
  const pows = stations.map((s) => new THREE.Vector3(s.superPow ?? 2.0, 0, 0));

  const posCurve = new THREE.CatmullRomCurve3(ys, false, 'centripetal', 0.5);
  const dimCurve = new THREE.CatmullRomCurve3(dims, false, 'centripetal', 0.5);
  const powCurve = new THREE.CatmullRomCurve3(pows, false, 'centripetal', 0.5);

  const ringCount = heightSegs + 1;
  const cols = radialSegs + 1;
  const vertCount = ringCount * cols + (capEnds ? 2 : 0);

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  for (let r = 0; r < ringCount; r++) {
    const t = r / heightSegs;
    const center = posCurve.getPoint(t);
    const dim = dimCurve.getPoint(t);
    const pVal = Math.max(1.6, Math.min(3.4, powCurve.getPoint(t).x));

    for (let c = 0; c <= radialSegs; c++) {
      const u = c / radialSegs;
      const angle = u * Math.PI * 2;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);

      // Superellipse shaping for subtle anatomical chest/shoulder/shin definition
      const sx = Math.sign(cosA) * Math.pow(Math.abs(cosA), 2 / pVal);
      const sz = Math.sign(sinA) * Math.pow(Math.abs(sinA), 2 / pVal);

      let rx = dim.x;
      let rz = dim.y;
      let dx = 0;
      let dz = 0;

      // Anterior/posterior asymmetric profile (sinA > 0 is +Z front)
      if (dim.z !== 0 && sinA > 0) {
        rz += dim.z * sinA;
      }

      if (modulator) {
        const mod = modulator(t, angle, center.y);
        if (mod.dr) {
          rx += mod.dr;
          rz += mod.dr;
        }
        if (mod.dx) dx += mod.dx;
        if (mod.dz) dz += mod.dz;
      }

      const vIdx = r * cols + c;
      positions[vIdx * 3] = center.x + sx * Math.max(0.002, rx) + dx;
      positions[vIdx * 3 + 1] = center.y;
      positions[vIdx * 3 + 2] = center.z + sz * Math.max(0.002, rz) + dz;

      uvs[vIdx * 2] = u;
      uvs[vIdx * 2 + 1] = t;
    }
  }

  for (let r = 0; r < heightSegs; r++) {
    for (let c = 0; c < radialSegs; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;
      indices.push(a, b, d);
      indices.push(b, e, d);
    }
  }

  if (capEnds && n >= 2) {
    const botIdx = ringCount * cols;
    const topIdx = botIdx + 1;
    const botCenter = posCurve.getPoint(0);
    const topCenter = posCurve.getPoint(1);

    positions[botIdx * 3] = botCenter.x;
    positions[botIdx * 3 + 1] = botCenter.y;
    positions[botIdx * 3 + 2] = botCenter.z;
    uvs[botIdx * 2] = 0.5;
    uvs[botIdx * 2 + 1] = 0;

    positions[topIdx * 3] = topCenter.x;
    positions[topIdx * 3 + 1] = topCenter.y;
    positions[topIdx * 3 + 2] = topCenter.z;
    uvs[topIdx * 2] = 0.5;
    uvs[topIdx * 2 + 1] = 1;

    for (let c = 0; c < radialSegs; c++) {
      indices.push(botIdx, c + 1, c);
      const topRow = heightSegs * cols;
      indices.push(topIdx, topRow + c, topRow + c + 1);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geom.setAttribute('uv2', new THREE.BufferAttribute(new Float32Array(uvs), 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * Helper to copy uv -> uv2 on built-in Three.js geometries for aoMap compatibility.
 */
export function ensureUv2<T extends THREE.BufferGeometry>(geom: T): T {
  const uv = geom.getAttribute('uv');
  if (uv && !geom.getAttribute('uv2')) {
    geom.setAttribute('uv2', uv.clone());
  }
  return geom;
}

/**
 * Builds a realistic sculpted human cranium, face & neck geometry via targeted
 * anatomical vertex displacement (brow, eye sockets, nasal bridge/tip,
 * zygomatic cheekbones, upper/lower lips, chin, mandible jawline, occiput).
 */
function createSculptedHeadGeometry(): THREE.BufferGeometry {
  const geom = new THREE.SphereGeometry(0.104, 48, 36);
  const pos = geom.getAttribute('position');
  const v = new THREE.Vector3();

  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);

    // Normalize coordinates relative to base radius 0.104
    const nx = v.x / 0.104;
    const ny = v.y / 0.104;
    const nz = v.z / 0.104;

    // Base human cranium elongation (slightly taller & deeper front-to-back)
    let x = v.x * 0.84;
    let y = v.y * 1.13;
    let z = v.z * 0.98;

    // Narrow temple/jaw width naturally below cheekbones
    if (ny < 0.05) {
      const jawT = Math.min(1, (-ny + 0.05) / 1.05);
      x *= 1 - jawT * 0.28;
      // Forward chin projection + tucked submental neck transition
      if (nz > 0.15) {
        z += Math.exp(-Math.pow((ny + 0.72) * 3.8, 2)) * 0.016 * Math.exp(-nx * nx * 4.5);
      } else if (nz < -0.1) {
        // Occipital tuck into neck nape
        z *= 1 - jawT * 0.18;
      }
    }

    // Flatten slightly at temples and extend occipital curve slightly in back
    if (nz < -0.2 && ny > -0.2 && ny < 0.5) {
      z -= 0.008 * Math.cos((ny - 0.15) * 2.2);
    }

    // Facial features strictly on anterior hemisphere (nz > 0.2)
    if (nz > 0.2) {
      const faceMask = Math.min(1, (nz - 0.2) / 0.4);

      // Gently flatten front facial plane so features read cleanly
      z -= 0.005 * faceMask * Math.exp(-nx * nx * 2.2);

      // Brow ridge (supraorbital prominence)
      const brow =
        Math.exp(-Math.pow((ny - 0.22) * 7.5, 2)) *
        Math.exp(-Math.pow(nx * 1.65, 2)) *
        0.009;
      z += brow * faceMask;

      // Left & right orbital eye sockets (subtle recession)
      const eyeL = Math.exp(-Math.pow((nx + 0.31) * 5.2, 2) - Math.pow((ny - 0.08) * 6.5, 2));
      const eyeR = Math.exp(-Math.pow((nx - 0.31) * 5.2, 2) - Math.pow((ny - 0.08) * 6.5, 2));
      z -= (eyeL + eyeR) * 0.014 * faceMask;

      // Zygomatic cheekbones
      const cheekL = Math.exp(-Math.pow((nx + 0.44) * 3.8, 2) - Math.pow((ny + 0.14) * 4.5, 2));
      const cheekR = Math.exp(-Math.pow((nx - 0.44) * 3.8, 2) - Math.pow((ny + 0.14) * 4.5, 2));
      z += (cheekL + cheekR) * 0.011 * faceMask;
      x += Math.sign(nx) * (cheekL + cheekR) * 0.004;

      // Nasal bridge & tip
      const noseWidth = Math.exp(-Math.pow(nx * 6.6, 2));
      const noseBridge = Math.exp(-Math.pow((ny + 0.05) * 3.2, 2)) * (ny > -0.32 && ny < 0.22 ? 1 : 0);
      const noseTip = Math.exp(-Math.pow((ny + 0.24) * 6.8, 2)) * Math.exp(-Math.pow(nx * 5.4, 2));
      z += (noseBridge * 0.017 + noseTip * 0.022) * noseWidth * faceMask;

      // Subnasal philtrum + sculpted upper & lower lips (calm neutral expression)
      const mouthWidth = Math.exp(-Math.pow(nx * 3.8, 2));
      const upperLip = Math.exp(-Math.pow((ny + 0.43) * 14, 2)) * mouthWidth;
      const lipPart = Math.exp(-Math.pow((ny + 0.49) * 26, 2)) * mouthWidth;
      const lowerLip = Math.exp(-Math.pow((ny + 0.55) * 13, 2)) * Math.exp(-Math.pow(nx * 4.4, 2));
      z += (upperLip * 0.009 - lipPart * 0.0055 + lowerLip * 0.0085) * faceMask;

      // Subtle jaw corner definition
      const jawCorner =
        Math.exp(-Math.pow((Math.abs(nx) - 0.56) * 4.2, 2)) *
        Math.exp(-Math.pow((ny + 0.48) * 3.8, 2));
      x += Math.sign(nx) * jawCorner * 0.006;
    }

    pos.setXYZ(i, x, y, z);
  }

  ensureUv2(geom);
  geom.computeVertexNormals();
  return geom;
}

export interface HumanHeadRig {
  group: THREE.Group;
  skinMaterial: THREE.MeshPhysicalMaterial;
  extraMaterials: THREE.Material[];
}

export interface HumanHeadAppearance {
  hairColor?: number;
  skinTint?: number;
}

/**
 * Builds an anatomically sculpted humanoid head + neck + facial landmarks + eyes + ears
 * + short flight crew hair & sleek low-profile astronaut comms cap.
 */
export function createSculptedHumanHead(
  skinMaps: SkinPbrMaps,
  eyeIrisTex: THREE.CanvasTexture,
  isAnatomyShell = false,
  appearance?: HumanHeadAppearance
): HumanHeadRig {
  const group = new THREE.Group();
  group.name = isAnatomyShell ? 'anatomy_head_shell' : 'human_head';

  const skinMaterial = new THREE.MeshPhysicalMaterial(
    isAnatomyShell
      ? {
          color: 0x7dd3fc,
          roughness: 0.28,
          metalness: 0.04,
          transparent: true,
          opacity: 0.24,
          depthWrite: false,
          clearcoat: 0.35,
          clearcoatRoughness: 0.24,
        }
      : {
          color: appearance?.skinTint ?? 0xffffff,
          map: skinMaps.map,
          normalMap: skinMaps.normalMap,
          normalScale: new THREE.Vector2(0.35, 0.35),
          roughnessMap: skinMaps.roughnessMap,
          roughness: 0.88,
          metalness: 0.0,
          sheen: 0.28,
          sheenRoughness: 0.72,
          sheenColor: new THREE.Color(0xf4b69c),
          clearcoat: 0.06,
          clearcoatRoughness: 0.65,
        }
  );

  // Head pivot sits at neck-skull hinge (~y=1.55 globally; locally head center at y=0.075)
  const headGeom = createSculptedHeadGeometry();
  const headMesh = new THREE.Mesh(headGeom, skinMaterial);
  headMesh.position.set(0, 0.072, 0.005);
  if (!isAnatomyShell) {
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
  }
  group.add(headMesh);

  // Anatomical Neck connecting sternal notch to base of cranium
  const neckGeom = createLoftedGeometry(
    [
      { y: -0.072, cx: 0, cz: -0.004, rx: 0.064, rz: 0.062 },
      { y: -0.035, cx: 0, cz: -0.002, rx: 0.054, rz: 0.054 },
      { y: 0.005, cx: 0, cz: 0.0, rx: 0.052, rz: 0.053 },
      { y: 0.032, cx: 0, cz: 0.003, rx: 0.056, rz: 0.058 },
    ],
    24,
    10
  );
  const neckMesh = new THREE.Mesh(neckGeom, skinMaterial);
  if (!isAnatomyShell) {
    neckMesh.castShadow = true;
    neckMesh.receiveShadow = true;
  }
  group.add(neckMesh);

  const extraMaterials: THREE.Material[] = [];

  if (isAnatomyShell) {
    return { group, skinMaterial, extraMaterials };
  }

  // Realistic Left & Right Eyes (iris + sclera + subtle eyelid rim + brows)
  const eyeMat = new THREE.MeshPhysicalMaterial({
    map: eyeIrisTex,
    roughness: 0.14,
    metalness: 0.0,
    clearcoat: 0.9,
    clearcoatRoughness: 0.08,
  });
  const lipTintMat = new THREE.MeshPhysicalMaterial({
    color: 0xb97c74,
    roughness: 0.56,
    metalness: 0.0,
    clearcoat: 0.14,
    clearcoatRoughness: 0.5,
  });
  const hairMat = new THREE.MeshStandardMaterial({
    color: appearance?.hairColor ?? 0x262932,
    roughness: 0.82,
    metalness: 0.04,
  });
  const snoopyCapMat = new THREE.MeshStandardMaterial({
    color: 0x18202c,
    roughness: 0.72,
    metalness: 0.12,
  });
  const capTrimMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.32,
    metalness: 0.78,
  });
  extraMaterials.push(eyeMat, lipTintMat, hairMat, snoopyCapMat, capTrimMat);

  ([-1, 1] as const).forEach((side) => {
    // Eyeball positioned inside orbital socket
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.0125, 20, 16), eyeMat);
    eye.position.set(side * 0.029, 0.081, 0.082);
    // Rotate SphereGeometry equator/UV center (z+ facing) so iris faces +Z
    eye.rotation.y = -Math.PI / 2;
    group.add(eye);

    // Subtle upper eyelid arc
    const eyelid = new THREE.Mesh(
      new THREE.TorusGeometry(0.013, 0.0022, 8, 16, Math.PI * 0.9),
      skinMaterial
    );
    eyelid.position.set(side * 0.029, 0.082, 0.083);
    eyelid.rotation.set(0.18, side * 0.12, 0.15);
    group.add(eyelid);

    // Sculpted eyebrow
    const brow = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.0024, 0.02, 4, 8),
      hairMat
    );
    brow.position.set(side * 0.029, 0.097, 0.089);
    brow.rotation.z = Math.PI / 2 - side * 0.1;
    brow.rotation.y = side * -0.18;
    group.add(brow);

    // Outer Ear
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.016, 14, 12), skinMaterial);
    ear.scale.set(0.42, 1.35, 0.78);
    ear.position.set(side * 0.086, 0.068, -0.005);
    ear.rotation.y = side * 0.25;
    group.add(ear);
  });

  // Subtle neutral lip contour tint
  const lipStrip = new THREE.Mesh(new THREE.CapsuleGeometry(0.0042, 0.026, 4, 12), lipTintMat);
  lipStrip.position.set(0, 0.024, 0.094);
  lipStrip.rotation.z = Math.PI / 2;
  lipStrip.scale.set(1, 1, 0.55);
  group.add(lipStrip);

  // Short cropped crew hair / hairline cap
  const hairCap = new THREE.Mesh(
    new THREE.SphereGeometry(0.106, 32, 24, 0, Math.PI * 2, 0, Math.PI * 0.52),
    hairMat
  );
  hairCap.scale.set(0.84, 1.12, 0.99);
  hairCap.position.set(0, 0.075, 0.0);
  hairCap.rotation.x = -0.26;
  group.add(hairCap);

  // Astronaut EVA Communications Cap ("Snoopy Cap") temple ear-cups & chin/boom mic
  const commsBand = new THREE.Mesh(
    new THREE.TorusGeometry(0.094, 0.0085, 8, 28, Math.PI * 1.1),
    snoopyCapMat
  );
  commsBand.position.set(0, 0.088, -0.01);
  commsBand.rotation.z = -Math.PI * 0.05;
  group.add(commsBand);

  ([-1, 1] as const).forEach((side) => {
    const earCup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.024, 0.014, 16),
      snoopyCapMat
    );
    earCup.rotation.z = Math.PI / 2;
    earCup.position.set(side * 0.092, 0.068, -0.008);
    group.add(earCup);

    const earTrim = new THREE.Mesh(
      new THREE.TorusGeometry(0.02, 0.0025, 8, 20),
      capTrimMat
    );
    earTrim.rotation.y = Math.PI / 2;
    earTrim.position.set(side * 0.099, 0.068, -0.008);
    group.add(earTrim);
  });

  // Slender comms microphone boom curving cleanly near left cheek (never hiding mouth)
  const micCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.094, 0.062, 0.002),
    new THREE.Vector3(-0.084, 0.036, 0.052),
    new THREE.Vector3(-0.044, 0.022, 0.095),
  ]);
  const micBoom = new THREE.Mesh(new THREE.TubeGeometry(micCurve, 12, 0.0022, 6, false), capTrimMat);
  const micTip = new THREE.Mesh(new THREE.SphereGeometry(0.0048, 10, 8), snoopyCapMat);
  micTip.position.set(-0.042, 0.022, 0.096);
  group.add(micBoom, micTip);

  return { group, skinMaterial, extraMaterials };
}

/**
 * Builds an articulated 5-finger human or EVA gloved hand (palm + thumb + 4 fingers).
 */
export function createArticulatedHand(
  side: -1 | 1,
  isGlove: boolean,
  mainMat: THREE.Material,
  padMat: THREE.Material,
  trimMat: THREE.Material
): THREE.Group {
  const hand = new THREE.Group();
  hand.name = `${isGlove ? 'glove' : 'hand'}_${side < 0 ? 'left' : 'right'}`;

  const palmW = isGlove ? 0.038 : 0.032;
  const palmH = isGlove ? 0.084 : 0.076;
  const palmD = isGlove ? 0.026 : 0.02;

  // Tapered sculpted palm
  const palmGeom = createLoftedGeometry(
    [
      { y: 0.0, rx: palmW * 0.78, rz: palmD * 0.85, superPow: 2.3 },
      { y: -palmH * 0.45, rx: palmW, rz: palmD, superPow: 2.5 },
      { y: -palmH, rx: palmW * 0.94, rz: palmD * 0.78, superPow: 2.5 },
    ],
    18,
    8
  );
  const palm = new THREE.Mesh(palmGeom, mainMat);
  if (isGlove) palm.castShadow = true;
  hand.add(palm);

  if (isGlove) {
    // Dorsal thermal knuckle guard
    const knuckleGuard = new THREE.Mesh(
      new THREE.BoxGeometry(palmW * 1.65, 0.018, palmD * 1.15),
      padMat
    );
    knuckleGuard.position.set(0, -palmH * 0.78, -palmD * 0.35);
    hand.add(knuckleGuard);
  }

  // 4 Distinct Articulated Fingers (index -> pinky)
  const fingerSpecs = [
    { xOff: -side * palmW * 0.62, len: isGlove ? 0.068 : 0.064, rad: isGlove ? 0.0095 : 0.0072, curl: 0.24 },
    { xOff: -side * palmW * 0.21, len: isGlove ? 0.074 : 0.07, rad: isGlove ? 0.0098 : 0.0074, curl: 0.28 },
    { xOff: side * palmW * 0.21, len: isGlove ? 0.069 : 0.065, rad: isGlove ? 0.0092 : 0.007, curl: 0.32 },
    { xOff: side * palmW * 0.61, len: isGlove ? 0.056 : 0.052, rad: isGlove ? 0.0082 : 0.0062, curl: 0.36 },
  ];

  fingerSpecs.forEach((spec) => {
    const fBase = new THREE.Group();
    fBase.position.set(spec.xOff, -palmH * 0.96, 0.002);
    fBase.rotation.x = spec.curl;

    const proxLen = spec.len * 0.55;
    const distLen = spec.len * 0.45;

    const prox = new THREE.Mesh(
      new THREE.CapsuleGeometry(spec.rad, proxLen, 4, 10),
      mainMat
    );
    prox.position.y = -proxLen * 0.5;
    if (isGlove) prox.castShadow = true;
    fBase.add(prox);

    const distGroup = new THREE.Group();
    distGroup.position.set(0, -proxLen - spec.rad * 0.4, 0);
    distGroup.rotation.x = spec.curl * 1.15;
    const dist = new THREE.Mesh(
      new THREE.CapsuleGeometry(spec.rad * 0.86, distLen, 4, 10),
      isGlove ? trimMat : mainMat
    );
    dist.position.y = -distLen * 0.5;
    distGroup.add(dist);
    fBase.add(distGroup);

    hand.add(fBase);
  });

  // Opposable Articulated Thumb (facing inward & slightly forward)
  const thumbGroup = new THREE.Group();
  thumbGroup.position.set(-side * palmW * 0.92, -palmH * 0.36, palmD * 0.48);
  thumbGroup.rotation.z = -side * 0.58;
  thumbGroup.rotation.x = 0.34;
  thumbGroup.rotation.y = side * 0.35;

  const tRad = isGlove ? 0.011 : 0.0084;
  const tProx = new THREE.Mesh(new THREE.CapsuleGeometry(tRad, 0.028, 4, 10), mainMat);
  tProx.position.y = -0.015;
  thumbGroup.add(tProx);

  const tDist = new THREE.Mesh(
    new THREE.CapsuleGeometry(tRad * 0.85, 0.024, 4, 10),
    isGlove ? trimMat : mainMat
  );
  tDist.position.set(0, -0.042, 0.004);
  tDist.rotation.x = 0.25;
  thumbGroup.add(tDist);

  hand.add(thumbGroup);
  return hand;
}

export interface AnatomyVisualizationRig {
  shellGroup: THREE.Group;
  shellMaterial: THREE.MeshPhysicalMaterial;
  systems: Record<TwinCategoryId, { group: THREE.Group; materials: THREE.Material[] }>;
  heartOrganGroup: THREE.Group;
  heartOrganMat: THREE.MeshStandardMaterial;
}

/**
 * Creates the full semi-transparent sculpted human body silhouette + 4 non-graphic
 * scientific internal anatomical systems (Cardiovascular, Bone & Musculoskeletal,
 * Sleep & Circadian, Immune Sentinel).
 */
export function createAnatomicalHumanFigure(
  skinMaps: SkinPbrMaps,
  eyeIrisTex: THREE.CanvasTexture
): AnatomyVisualizationRig {
  const shellGroup = new THREE.Group();
  shellGroup.name = 'anatomy_human_silhouette';

  const shellMaterial = new THREE.MeshPhysicalMaterial({
    color: 0x93c5fd,
    emissive: 0x0c4a6e,
    emissiveIntensity: 0.22,
    roughness: 0.26,
    metalness: 0.04,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    clearcoat: 0.45,
    clearcoatRoughness: 0.2,
    side: THREE.FrontSide,
  });

  // 1. Sculpted Head Silhouette
  const anatomyHead = createSculptedHumanHead(skinMaps, eyeIrisTex, true);
  anatomyHead.group.position.set(0, 1.56, 0.004);
  // Reuse shellMaterial across head + neck silhouette so opacity fades uniformly
  anatomyHead.group.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (m.isMesh) m.material = shellMaterial;
  });
  anatomyHead.skinMaterial.dispose();
  shellGroup.add(anatomyHead.group);

  // 2. Sculpted Human Torso & Pelvis Silhouette (y = 0.84 to y = 1.52)
  const torsoGeom = createLoftedGeometry(
    [
      { y: 0.82, rx: 0.145, rz: 0.105, superPow: 2.2 },
      { y: 0.91, rx: 0.162, rz: 0.116, superPow: 2.3 },
      { y: 1.03, rx: 0.142, rz: 0.102, superPow: 2.2 },
      { y: 1.18, rx: 0.158, rz: 0.114, frontBias: 0.012, superPow: 2.3 },
      { y: 1.33, rx: 0.186, rz: 0.128, frontBias: 0.022, superPow: 2.4 },
      { y: 1.44, rx: 0.198, rz: 0.112, frontBias: 0.01, superPow: 2.3 },
      { y: 1.50, rx: 0.088, rz: 0.072, superPow: 2.0 },
    ],
    34,
    26,
    (t, angle) => {
      // Subtle pectoral & shoulder contour separation
      if (t > 0.65 && t < 0.9) {
        const chest = Math.sin(((t - 0.65) / 0.25) * Math.PI);
        const pecSplit = Math.abs(Math.cos(angle)) * 0.006 * chest;
        return { dr: pecSplit };
      }
      return {};
    }
  );
  const torsoMesh = new THREE.Mesh(torsoGeom, shellMaterial);
  shellGroup.add(torsoMesh);

  // 3. Sculpted Human Arms + 5-Finger Hands Silhouette
  ([-1, 1] as const).forEach((side) => {
    const armRoot = new THREE.Group();
    armRoot.position.set(side * 0.215, 1.41, 0);
    armRoot.rotation.z = side * 0.16;
    armRoot.rotation.x = -0.06;

    const armGeom = createLoftedGeometry(
      [
        { y: 0.02, rx: 0.056, rz: 0.054 },
        { y: -0.06, rx: 0.054, rz: 0.052 },
        { y: -0.18, rx: 0.047, rz: 0.047 },
        { y: -0.28, rx: 0.039, rz: 0.038 },
        { y: -0.36, rx: 0.042, rz: 0.04 },
        { y: -0.47, rx: 0.033, rz: 0.031 },
        { y: -0.54, rx: 0.027, rz: 0.023 },
      ],
      20,
      20
    );
    const armMesh = new THREE.Mesh(armGeom, shellMaterial);
    armRoot.add(armMesh);

    const hand = createArticulatedHand(side, false, shellMaterial, shellMaterial, shellMaterial);
    hand.position.set(0, -0.54, 0.004);
    hand.rotation.x = -0.18;
    armRoot.add(hand);

    shellGroup.add(armRoot);
  });

  // 4. Sculpted Human Legs & Feet Silhouette (grounded at y = 0.0)
  ([-1, 1] as const).forEach((side) => {
    const legGeom = createLoftedGeometry(
      [
        { y: 0.06, cx: side * 0.106, cz: -0.004, rx: 0.038, rz: 0.042 },
        { y: 0.16, cx: side * 0.106, cz: -0.004, rx: 0.042, rz: 0.045 },
        { y: 0.30, cx: side * 0.105, cz: -0.008, rx: 0.056, rz: 0.058 },
        { y: 0.45, cx: side * 0.103, cz: 0.005, rx: 0.052, rz: 0.054 },
        { y: 0.51, cx: side * 0.102, cz: 0.006, rx: 0.051, rz: 0.053 },
        { y: 0.68, cx: side * 0.098, cz: 0.004, rx: 0.072, rz: 0.074, frontBias: 0.008 },
        { y: 0.85, cx: side * 0.092, cz: 0.0, rx: 0.082, rz: 0.084 },
      ],
      22,
      24
    );
    shellGroup.add(new THREE.Mesh(legGeom, shellMaterial));

    const footGeom = createLoftedGeometry(
      [
        { y: 0.0, cx: side * 0.106, cz: 0.036, rx: 0.044, rz: 0.105, superPow: 2.4 },
        { y: 0.028, cx: side * 0.106, cz: 0.03, rx: 0.041, rz: 0.096, superPow: 2.3 },
        { y: 0.065, cx: side * 0.106, cz: 0.0, rx: 0.037, rz: 0.046 },
      ],
      18,
      8
    );
    shellGroup.add(new THREE.Mesh(footGeom, shellMaterial));
  });

  // --------------------------------------------------------------------------
  // Internal Non-Graphic Scientific Systems (Shown cleanly inside silhouette)
  // --------------------------------------------------------------------------
  const makeSysMat = (colorHex: number, emissiveHex: number, emissiveInt = 0.65) =>
    new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: emissiveHex,
      emissiveIntensity: emissiveInt,
      roughness: 0.36,
      metalness: 0.18,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });

  const makePathTube = (pts: [number, number, number][], radius: number, mat: THREE.Material) => {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
    const geom = new THREE.TubeGeometry(curve, 26, radius, 8, false);
    return new THREE.Mesh(geom, mat);
  };

  // --- SYSTEM A: Cardiovascular (Heart + Arterial & Venous Tree) ---
  const cardioGroup = new THREE.Group();
  cardioGroup.name = 'system_cardiovascular';
  const arteryMat = makeSysMat(0xf43f5e, 0xe11d48, 0.78);
  const veinMat = makeSysMat(0x38bdf8, 0x0284c7, 0.62);
  const heartOrganMat = makeSysMat(0xfb7185, 0xe11d48, 0.92);

  // Anatomically shaped 4-chambered silhouette heart slightly left of midline
  const heartOrganGroup = new THREE.Group();
  heartOrganGroup.position.set(0.028, 1.285, 0.036);

  const leftVentricle = new THREE.Mesh(new THREE.SphereGeometry(0.034, 20, 16), heartOrganMat);
  leftVentricle.scale.set(0.86, 1.32, 0.88);
  leftVentricle.rotation.z = -0.35;
  leftVentricle.position.set(0.008, -0.006, 0.004);

  const rightVentricle = new THREE.Mesh(new THREE.SphereGeometry(0.029, 18, 14), heartOrganMat);
  rightVentricle.scale.set(0.92, 1.15, 0.82);
  rightVentricle.rotation.z = -0.15;
  rightVentricle.position.set(-0.015, 0.002, 0.008);

  const rightAtrium = new THREE.Mesh(new THREE.SphereGeometry(0.021, 16, 12), veinMat);
  rightAtrium.position.set(-0.022, 0.028, -0.004);

  const aorticRoot = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.034, 12), arteryMat);
  aorticRoot.position.set(0.002, 0.036, 0.002);
  aorticRoot.rotation.z = -0.22;

  heartOrganGroup.add(leftVentricle, rightVentricle, rightAtrium, aorticRoot);
  cardioGroup.add(heartOrganGroup);

  // Arterial & Venous Tree across Thorax, Head, Arms & Legs
  cardioGroup.add(
    // Aortic arch -> Descending abdominal aorta
    makePathTube(
      [
        [0.028, 1.32, 0.036],
        [0.018, 1.375, 0.025],
        [0.004, 1.385, -0.012],
        [0.004, 1.24, -0.016],
        [0.004, 1.04, -0.008],
        [0.0, 0.91, -0.004],
      ],
      0.0075,
      arteryMat
    ),
    // Superior Vena Cava & IVC
    makePathTube(
      [
        [-0.012, 1.44, 0.012],
        [-0.008, 1.31, 0.02],
        [-0.01, 1.08, 0.004],
        [-0.01, 0.91, -0.002],
      ],
      0.0068,
      veinMat
    ),
    // Bilateral Carotids into Cranium
    makePathTube(
      [
        [0.016, 1.375, 0.02],
        [-0.024, 1.48, 0.016],
        [-0.026, 1.61, 0.018],
      ],
      0.0045,
      arteryMat
    ),
    makePathTube(
      [
        [0.018, 1.375, 0.02],
        [0.024, 1.48, 0.016],
        [0.026, 1.61, 0.018],
      ],
      0.0045,
      arteryMat
    ),
    // Left & Right Subclavian -> Brachial -> Radial Arteries
    makePathTube(
      [
        [0.012, 1.375, 0.02],
        [-0.11, 1.41, 0.008],
        [-0.215, 1.40, 0.0],
        [-0.255, 1.18, 0.012],
        [-0.295, 0.94, 0.034],
      ],
      0.0044,
      arteryMat
    ),
    makePathTube(
      [
        [0.012, 1.375, 0.02],
        [0.11, 1.41, 0.008],
        [0.215, 1.40, 0.0],
        [0.255, 1.18, 0.012],
        [0.295, 0.94, 0.034],
      ],
      0.0044,
      arteryMat
    ),
    // Bilateral Iliac -> Femoral -> Tibial Pathways
    makePathTube(
      [
        [0.0, 0.91, -0.004],
        [-0.078, 0.84, 0.012],
        [-0.098, 0.56, 0.016],
        [-0.104, 0.16, -0.006],
      ],
      0.0052,
      arteryMat
    ),
    makePathTube(
      [
        [0.0, 0.91, -0.004],
        [0.078, 0.84, 0.012],
        [0.098, 0.56, 0.016],
        [0.104, 0.16, -0.006],
      ],
      0.0052,
      arteryMat
    ),
    // Femoral Venous Return
    makePathTube(
      [
        [-0.01, 0.91, -0.002],
        [-0.088, 0.82, 0.018],
        [-0.106, 0.52, 0.01],
        [-0.11, 0.16, -0.012],
      ],
      0.0042,
      veinMat
    ),
    makePathTube(
      [
        [-0.01, 0.91, -0.002],
        [0.088, 0.82, 0.018],
        [0.106, 0.52, 0.01],
        [0.11, 0.16, -0.012],
      ],
      0.0042,
      veinMat
    )
  );

  // --- SYSTEM B: Bone & Musculoskeletal (Skeleton + Restrained Major Muscle Groups) ---
  const boneGroup = new THREE.Group();
  boneGroup.name = 'system_bone';
  const boneMat = makeSysMat(0xe2e8f0, 0x34d399, 0.36);
  const muscleMat = makeSysMat(0x10b981, 0x059669, 0.42);

  // Skull vault inside cranium
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.074, 22, 18), boneMat);
  skull.scale.set(0.84, 1.05, 0.96);
  skull.position.set(0, 1.635, 0.004);
  boneGroup.add(skull);

  // Articulated Vertebral Column (Cervical, Thoracic, Lumbar vertebrae)
  for (let vIdx = 0; vIdx < 16; vIdx++) {
    const t = vIdx / 15;
    const vy = 0.92 + t * 0.62;
    const vz = -0.038 + Math.sin(t * Math.PI * 1.4) * 0.014;
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(0.019 - t * 0.005, 0.02 - t * 0.005, 0.024, 12),
      boneMat
    );
    disc.position.set(0, vy, vz);
    boneGroup.add(disc);
  }

  // Sternum & 7 Anatomical Rib Pairs
  const sternum = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.16, 4, 10), boneMat);
  sternum.position.set(0, 1.29, 0.088);
  boneGroup.add(sternum);

  for (let r = 0; r < 7; r++) {
    const ry = 1.38 - r * 0.032;
    const widthScale = Math.sin(((r + 1.5) / 9) * Math.PI);
    const rx = 0.082 + widthScale * 0.056;
    const rz = 0.068 + widthScale * 0.034;

    ([-1, 1] as const).forEach((side) => {
      const rib = makePathTube(
        [
          [side * 0.015, ry + 0.008, -0.038],
          [side * rx, ry + 0.002, 0.015],
          [side * (rx * 0.65), ry - 0.012, rz],
          [side * 0.014, ry - 0.016, 0.085],
        ],
        0.0052,
        boneMat
      );
      boneGroup.add(rib);
    });
  }

  // Bilateral Clavicles, Pelvis, Arms & Legs Skeleton
  ([-1, 1] as const).forEach((side) => {
    // Clavicle
    boneGroup.add(
      makePathTube(
        [
          [side * 0.016, 1.425, 0.068],
          [side * 0.1, 1.438, 0.048],
          [side * 0.195, 1.425, 0.005],
        ],
        0.0065,
        boneMat
      )
    );

    // Iliac Pelvic Crest
    boneGroup.add(
      makePathTube(
        [
          [side * 0.025, 0.91, -0.032],
          [side * 0.115, 0.94, 0.002],
          [side * 0.102, 0.87, 0.048],
          [side * 0.022, 0.84, 0.042],
        ],
        0.013,
        boneMat
      )
    );

    // Humerus + Radius/Ulna
    boneGroup.add(
      makePathTube(
        [
          [side * 0.21, 1.41, 0.0],
          [side * 0.245, 1.25, -0.006],
          [side * 0.268, 1.12, 0.008],
          [side * 0.295, 0.94, 0.034],
        ],
        0.011,
        boneMat
      )
    );

    // Femur (with anatomical femoral neck!) + Patella + Tibia
    boneGroup.add(
      makePathTube(
        [
          [side * 0.088, 0.85, 0.005],
          [side * 0.106, 0.81, 0.008],
          [side * 0.102, 0.52, 0.008],
        ],
        0.015,
        boneMat
      ),
      makePathTube(
        [
          [side * 0.102, 0.48, 0.006],
          [side * 0.105, 0.28, -0.002],
          [side * 0.106, 0.06, -0.004],
        ],
        0.013,
        boneMat
      )
    );

    const patella = new THREE.Mesh(new THREE.SphereGeometry(0.018, 12, 10), boneMat);
    patella.position.set(side * 0.103, 0.495, 0.036);
    boneGroup.add(patella);

    // Restrained major muscle contours (Deltoids, Pectorals, Quadriceps)
    const deltoid = new THREE.Mesh(new THREE.SphereGeometry(0.044, 14, 12), muscleMat);
    deltoid.scale.set(0.85, 1.35, 0.9);
    deltoid.position.set(side * 0.206, 1.39, 0.005);
    boneGroup.add(deltoid);

    const pec = new THREE.Mesh(new THREE.SphereGeometry(0.056, 14, 12), muscleMat);
    pec.scale.set(1.15, 0.72, 0.42);
    pec.position.set(side * 0.082, 1.32, 0.095);
    boneGroup.add(pec);

    const quad = new THREE.Mesh(new THREE.CapsuleGeometry(0.038, 0.22, 6, 12), muscleMat);
    quad.position.set(side * 0.101, 0.68, 0.022);
    boneGroup.add(quad);
  });

  // --- SYSTEM C: Sleep & Circadian (Restrained Cranial & Suprachiasmatic Guide) ---
  const sleepGroup = new THREE.Group();
  sleepGroup.name = 'system_sleep';
  const sleepMat = makeSysMat(0x818cf8, 0x6366f1, 0.8);
  const brainShellMat = makeSysMat(0xa5b4fc, 0x6366f1, 0.45);

  // Subtle non-graphic cerebral hemisphere silhouette + cerebellum + circadian phase halo
  ([-1, 1] as const).forEach((side) => {
    const hemi = new THREE.Mesh(new THREE.SphereGeometry(0.042, 18, 14), brainShellMat);
    hemi.scale.set(0.76, 1.02, 1.24);
    hemi.position.set(side * 0.024, 1.655, 0.0);
    sleepGroup.add(hemi);
  });
  const scnNode = new THREE.Mesh(new THREE.SphereGeometry(0.014, 14, 12), sleepMat);
  scnNode.position.set(0, 1.622, 0.026);
  const sleepArcOuter = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.004, 10, 48), sleepMat);
  sleepArcOuter.position.set(0, 1.64, 0.01);
  sleepArcOuter.rotation.set(Math.PI * 0.42, 0.26, 0);
  const sleepArcInner = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.0036, 10, 44), sleepMat);
  sleepArcInner.position.set(0, 1.645, 0.012);
  sleepArcInner.rotation.set(Math.PI * 0.58, -0.24, 0);
  sleepGroup.add(scnNode, sleepArcOuter, sleepArcInner);

  // --- SYSTEM D: Immune / Possible Illness (Conceptual Sentinel Lymphatic Network) ---
  const immuneGroup = new THREE.Group();
  immuneGroup.name = 'system_immune';
  const immuneMat = makeSysMat(0xfbbf24, 0xf59e0b, 0.78);

  const nodeCoords: [number, number, number][] = [
    [-0.038, 1.49, 0.028], // Cervical sentinel nodes
    [0.038, 1.49, 0.028],
    [-0.145, 1.35, 0.032], // Axillary nodes
    [0.145, 1.35, 0.032],
    [0.0, 1.28, 0.02], // Thoracic duct sentinel
    [0.0, 1.11, 0.016], // Cisterna chyli / abdominal sentinel
    [-0.072, 0.9, 0.048], // Inguinal sentinel
    [0.072, 0.9, 0.048],
  ];
  nodeCoords.forEach((pt) => {
    const node = new THREE.Mesh(new THREE.SphereGeometry(0.014, 12, 10), immuneMat);
    node.position.set(pt[0], pt[1], pt[2]);
    immuneGroup.add(node);
  });

  immuneGroup.add(
    // Thoracic duct axis + bilateral axillary + inguinal lymphatic guides
    makePathTube(
      [
        [0.0, 1.5, 0.015],
        [0.0, 1.28, 0.02],
        [0.0, 1.11, 0.016],
        [-0.072, 0.9, 0.048],
      ],
      0.0038,
      immuneMat
    ),
    makePathTube(
      [
        [0.0, 1.11, 0.016],
        [0.072, 0.9, 0.048],
      ],
      0.0038,
      immuneMat
    ),
    makePathTube(
      [
        [0.0, 1.37, 0.022],
        [-0.145, 1.35, 0.032],
        [-0.255, 1.18, 0.02],
        [-0.31, 0.95, 0.045],
      ],
      0.0036,
      immuneMat
    ),
    makePathTube(
      [
        [0.0, 1.37, 0.022],
        [0.145, 1.35, 0.032],
      ],
      0.0036,
      immuneMat
    )
  );

  return {
    shellGroup,
    shellMaterial,
    systems: {
      cardiovascular: { group: cardioGroup, materials: [arteryMat, veinMat, heartOrganMat] },
      bone: { group: boneGroup, materials: [boneMat, muscleMat] },
      sleep: { group: sleepGroup, materials: [sleepMat, brainShellMat] },
      immune: { group: immuneGroup, materials: [immuneMat] },
    },
    heartOrganGroup,
    heartOrganMat,
  };
}
