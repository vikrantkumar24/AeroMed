import * as THREE from 'three';

export interface SuitPbrMaps {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  aoMap: THREE.CanvasTexture;
}

export interface BellowsPbrMaps {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface SkinPbrMaps {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

/**
 * Generates a tangent-space normal map from a scalar heightfield buffer [0..1].
 */
function buildNormalMapFromHeightfield(
  heights: Float32Array,
  size: number,
  strength: number,
  repeatX: number,
  repeatY: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const d = img.data;
    for (let y = 0; y < size; y++) {
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;
      for (let x = 0; x < size; x++) {
        const xm = (x - 1 + size) % size;
        const xp = (x + 1) % size;

        const hL = heights[y * size + xm];
        const hR = heights[y * size + xp];
        const hU = heights[ym * size + x];
        const hD = heights[yp * size + x];

        const dx = (hL - hR) * strength;
        const dy = (hU - hD) * strength;
        const dz = 1.0;
        const invLen = 1.0 / Math.hypot(dx, dy, dz);

        const idx = (y * size + x) * 4;
        d[idx] = Math.round((dx * invLen * 0.5 + 0.5) * 255);
        d[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
        d[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
        d[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  return tex;
}

function buildGrayscaleTextureFromField(
  field: Float32Array,
  size: number,
  repeatX: number,
  repeatY: number
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const img = ctx.createImageData(size, size);
    const d = img.data;
    for (let i = 0; i < size * size; i++) {
      const v = Math.max(0, Math.min(255, Math.round(field[i] * 255)));
      const idx = i * 4;
      d[idx] = v;
      d[idx + 1] = v;
      d[idx + 2] = v;
      d[idx + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  return tex;
}

/**
 * Aerospace Ortho-Fabric / Beta-Cloth PBR texture set:
 * subtle ripstop weave, tailored panel seams, diagonal tension creases,
 * calibrated matte-satin roughness, and ambient occlusion along seams.
 */
export function createSuitPbrMaps(size = 512): SuitPbrMaps {
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);
  const ao = new Float32Array(size * size);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const actx = albedoCanvas.getContext('2d');
  const albedoImg = actx ? actx.createImageData(size, size) : null;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;

      // Micro ripstop weave
      const warp = Math.sin(u * Math.PI * 128);
      const weft = Math.sin(v * Math.PI * 128);
      const weave = 0.5 + 0.08 * (warp * weft);

      // Gentle diagonal fabric tension folds across panels
      const fold1 = Math.sin((u * 2 + v * 3) * Math.PI * 2) * 0.14;
      const fold2 = Math.sin((u * 4 - v * 2 + 0.3) * Math.PI * 2) * 0.07;

      // Tailored vertical & horizontal panel seam grooves
      const seamX = Math.min(Math.abs(u - 0.25), Math.abs(u - 0.75));
      const seamY = Math.min(Math.abs(v - 0.33), Math.abs(v - 0.66));
      const seamDist = Math.min(seamX, seamY);
      const seamGroove = seamDist < 0.012 ? Math.cos((seamDist / 0.012) * Math.PI * 0.5) * 0.48 : 0;

      // Subtle double-stitching ticks flanking seams
      const stitchBand = seamDist > 0.015 && seamDist < 0.022 && ((x + y) % 8 < 4) ? 0.1 : 0;

      const h = Math.max(0, Math.min(1, weave + fold1 + fold2 - seamGroove + stitchBand));
      height[i] = h;

      // Roughness: crisp matte ortho-fabric (0.62–0.84) with slightly denser seams
      rough[i] = Math.max(0.54, Math.min(0.9, 0.72 - fold1 * 0.18 + seamGroove * 0.25));

      // Ambient occlusion: crevices in seams & deep folds subtly darker
      ao[i] = Math.max(0.55, Math.min(1.0, 0.96 - seamGroove * 0.55 + fold1 * 0.12));

      if (albedoImg) {
        const base = 226 + (fold1 + fold2) * 26 - seamGroove * 52 + (warp * weft) * 3.5;
        const r = Math.max(155, Math.min(246, Math.round(base - 2)));
        const g = Math.max(162, Math.min(248, Math.round(base + 1)));
        const b = Math.max(170, Math.min(252, Math.round(base + 7)));
        const idx = i * 4;
        albedoImg.data[idx] = r;
        albedoImg.data[idx + 1] = g;
        albedoImg.data[idx + 2] = b;
        albedoImg.data[idx + 3] = 255;
      }
    }
  }

  if (actx && albedoImg) {
    actx.putImageData(albedoImg, 0, 0);
  }

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(2, 2);
  map.colorSpace = THREE.SRGBColorSpace;

  return {
    map,
    normalMap: buildNormalMapFromHeightfield(height, size, 3.2, 2, 2),
    roughnessMap: buildGrayscaleTextureFromField(rough, size, 2, 2),
    aoMap: buildGrayscaleTextureFromField(ao, size, 2, 2),
  };
}

/**
 * Pleated pressure-suit joint bellows texture (for shoulders, elbows, knees, waist).
 */
export function createBellowsPbrMaps(): BellowsPbrMaps {
  const size = 256;
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const actx = albedoCanvas.getContext('2d');
  const albedoImg = actx ? actx.createImageData(size, size) : null;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const pleat = Math.sin(v * Math.PI * 16);
    const rib = Math.pow(0.5 + 0.5 * pleat, 0.75);
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const weave = Math.sin(u * Math.PI * 64) * 0.03;
      const i = y * size + x;
      height[i] = Math.max(0, Math.min(1, rib * 0.9 + weave));
      rough[i] = 0.78 - rib * 0.22;

      if (albedoImg) {
        const shade = 78 + rib * 54;
        const idx = i * 4;
        albedoImg.data[idx] = Math.round(shade * 0.92);
        albedoImg.data[idx + 1] = Math.round(shade * 0.98);
        albedoImg.data[idx + 2] = Math.round(shade * 1.08);
        albedoImg.data[idx + 3] = 255;
      }
    }
  }

  if (actx && albedoImg) {
    actx.putImageData(albedoImg, 0, 0);
  }

  const map = new THREE.CanvasTexture(albedoCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;

  return {
    map,
    normalMap: buildNormalMapFromHeightfield(height, size, 4.5, 1, 1),
    roughnessMap: buildGrayscaleTextureFromField(rough, size, 1, 1),
  };
}

/**
 * Natural human facial skin maps (warm neutral tone, delicate cheek warmth,
 * subtle dermal pore relief & calibrated subsurface-like roughness so the face
 * never reads as plastic).
 */
export function createSkinPbrMaps(): SkinPbrMaps {
  const size = 256;
  const height = new Float32Array(size * size);
  const rough = new Float32Array(size * size);

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx ? ctx.createImageData(size, size) : null;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const i = y * size + x;

      // Deterministic pseudo-organic dermal micro-grain
      const grain =
        Math.sin(u * 137.5 + v * 91.3) * 0.35 +
        Math.cos(u * 211.1 - v * 173.7) * 0.35 +
        Math.sin((u + v) * 317.9) * 0.3;
      height[i] = 0.5 + grain * 0.14;
      rough[i] = 0.54 + grain * 0.05;

      if (ctx && img) {
        // Subtle natural facial undertone variation (warmer around mid-face)
        const centerDist = Math.hypot(u - 0.5, v - 0.52);
        const warmth = Math.max(0, 1 - centerDist * 2.1) * 8;
        const micro = grain * 3.2;
        const idx = i * 4;
        img.data[idx] = Math.min(255, Math.max(0, Math.round(216 + warmth + micro)));
        img.data[idx + 1] = Math.min(255, Math.max(0, Math.round(176 + warmth * 0.4 + micro)));
        img.data[idx + 2] = Math.min(255, Math.max(0, Math.round(150 + micro)));
        img.data[idx + 3] = 255;
      }
    }
  }

  if (ctx && img) {
    ctx.putImageData(img, 0, 0);
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;

  return {
    map,
    normalMap: buildNormalMapFromHeightfield(height, size, 1.35, 1, 1),
    roughnessMap: buildGrayscaleTextureFromField(rough, size, 1, 1),
  };
}

/**
 * Detailed human eye texture (sclera + limbal ring + striated iris + deep pupil)
 * mapped cleanly onto the eye sphere front pole.
 */
export function createEyeIrisTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // Sclera base (soft realistic off-white with subtle corner shading)
    ctx.fillStyle = '#edeae6';
    ctx.fillRect(0, 0, size, size);

    const cx = size * 0.5;
    const cy = size * 0.5;

    // Outer limbal shadow
    const limbus = ctx.createRadialGradient(cx, cy, 18, cx, cy, 42);
    limbus.addColorStop(0, '#365878');
    limbus.addColorStop(0.62, '#2d4b69');
    limbus.addColorStop(0.88, '#17283b');
    limbus.addColorStop(1, 'rgba(237, 234, 230, 0)');
    ctx.fillStyle = limbus;
    ctx.beginPath();
    ctx.arc(cx, cy, 42, 0, Math.PI * 2);
    ctx.fill();

    // Fine iris radial fibers
    ctx.strokeStyle = 'rgba(125, 178, 214, 0.35)';
    ctx.lineWidth = 1;
    for (let a = 0; a < 48; a++) {
      const theta = (a / 48) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(theta) * 14, cy + Math.sin(theta) * 14);
      ctx.lineTo(cx + Math.cos(theta) * 34, cy + Math.sin(theta) * 34);
      ctx.stroke();
    }

    // Crisp pupil
    ctx.fillStyle = '#070a10';
    ctx.beginPath();
    ctx.arc(cx, cy, 14, 0, Math.PI * 2);
    ctx.fill();

    // Subtle specular eye glint
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.beginPath();
    ctx.arc(cx - 7, cy - 8, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createPlssDisplayTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#060c17';
    ctx.fillRect(0, 0, 256, 160);
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
    ctx.lineWidth = 3;
    ctx.strokeRect(8, 8, 240, 144);

    // Subtle ECG waveform
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    const pts = [80, 78, 80, 72, 92, 42, 108, 78, 82, 80, 79, 80, 70, 96, 46, 104, 80];
    pts.forEach((y, i) => {
      const x = 20 + (i / (pts.length - 1)) * 216;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    ctx.fillStyle = '#7dd3fc';
    ctx.fillRect(22, 22, 46, 8);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.fillRect(76, 22, 74, 8);
    ctx.fillRect(22, 124, 96, 6);
    ctx.fillStyle = '#34d399';
    ctx.fillRect(198, 22, 34, 8);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createMissionPatchTexture(accentHex = '#38bdf8'): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#0b1526';
    ctx.beginPath();
    ctx.arc(64, 64, 58, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(64, 64, 54, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(64, 66, 38, 16, -0.35, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#e0f2fe';
    ctx.beginPath();
    ctx.arc(64, 52, 8, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSoftGlowSpriteTexture(innerRgba: string, outerRgba: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
    grad.addColorStop(0, innerRgba);
    grad.addColorStop(0.42, outerRgba);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
