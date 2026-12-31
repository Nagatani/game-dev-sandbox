import * as THREE from 'three';
import { GAME_CONFIG } from '../config';
import { disposeObject3D } from '../core/Dispose';

function createSeededRand(seedInit: number): () => number {
  let seed = seedInit;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

/**
 * Generates paired color + roughness + bump Canvas 2D textures for wet asphalt with glossy puddles
 * and subtle colorful neon reflection sheen.
 * Dark areas in roughnessMap act as mirror-like puddles reflecting warm street lamps & signs.
 */
function createWetAsphaltTextures(
  anisotropy: number,
  repeatX: number,
  repeatY: number,
  baseHex: string,
  includeNeonSheen = true
): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d');

  const rand = createSeededRand(9001);

  if (cCtx && rCtx && bCtx) {
    cCtx.fillStyle = baseHex;
    cCtx.fillRect(0, 0, size, size);

    // Damp asphalt base roughness (~0.48) and neutral mid-gray bump
    rCtx.fillStyle = '#7c7c7c';
    rCtx.fillRect(0, 0, size, size);
    bCtx.fillStyle = '#808080';
    bCtx.fillRect(0, 0, size, size);

    // Fine aggregate grain (color, roughness, bump)
    for (let i = 0; i < 7200; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const s = rand() > 0.78 ? 3 : 2;
      const bright = rand() > 0.5;
      cCtx.fillStyle = bright ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.07)';
      cCtx.fillRect(x, y, s, s);

      rCtx.fillStyle = bright ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)';
      rCtx.fillRect(x, y, s, s);

      bCtx.fillStyle = bright ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.22)';
      bCtx.fillRect(x, y, s, s);
    }

    // Irregular glossy rain puddles (low roughness = dark in roughnessMap, flat in bumpMap)
    const neonSheens = [
      'rgba(251, 146, 60, 0.14)',
      'rgba(56, 189, 248, 0.13)',
      'rgba(244, 114, 182, 0.11)',
      'rgba(250, 204, 21, 0.11)',
    ];
    for (let p = 0; p < 12; p++) {
      const cx = rand() * size;
      const cy = rand() * size;
      const rx = 34 + rand() * 72;
      const ry = 48 + rand() * 115;

      const rGrad = rCtx.createRadialGradient(cx, cy, rx * 0.15, cx, cy, Math.max(rx, ry));
      rGrad.addColorStop(0, 'rgba(8,8,8,0.96)');
      rGrad.addColorStop(0.65, 'rgba(20,20,20,0.85)');
      rGrad.addColorStop(1, 'rgba(124,124,124,0)');
      rCtx.save();
      rCtx.scale(1, ry / rx);
      rCtx.fillStyle = rGrad;
      rCtx.beginPath();
      rCtx.arc(cx, cy * (rx / ry), rx, 0, Math.PI * 2);
      rCtx.fill();
      rCtx.restore();

      // Flatten bump inside puddle so water surface looks glass-smooth
      bCtx.save();
      bCtx.scale(1, ry / rx);
      bCtx.fillStyle = 'rgba(128,128,128,0.88)';
      bCtx.beginPath();
      bCtx.arc(cx, cy * (rx / ry), rx * 0.85, 0, Math.PI * 2);
      bCtx.fill();
      bCtx.restore();

      const cGrad = cCtx.createRadialGradient(cx, cy, rx * 0.1, cx, cy, Math.max(rx, ry));
      cGrad.addColorStop(0, 'rgba(6,12,24,0.38)');
      cGrad.addColorStop(1, 'rgba(6,12,24,0)');
      cCtx.save();
      cCtx.scale(1, ry / rx);
      cCtx.fillStyle = cGrad;
      cCtx.beginPath();
      cCtx.arc(cx, cy * (rx / ry), rx, 0, Math.PI * 2);
      cCtx.fill();
      cCtx.restore();

      // Subtle stretched neon reflection inside glossy puddles
      if (includeNeonSheen && p % 2 === 0) {
        const sheenGrad = cCtx.createLinearGradient(cx, cy - ry * 0.65, cx, cy + ry * 0.65);
        sheenGrad.addColorStop(0, 'rgba(0,0,0,0)');
        sheenGrad.addColorStop(0.5, neonSheens[p % neonSheens.length]);
        sheenGrad.addColorStop(1, 'rgba(0,0,0,0)');
        cCtx.fillStyle = sheenGrad;
        cCtx.fillRect(cx - rx * 0.45, cy - ry * 0.65, rx * 0.9, ry * 1.3);
      }
    }
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeatX, repeatY);
  map.anisotropy = anisotropy;
  map.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(repeatX, repeatY);
  roughnessMap.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(repeatX, repeatY);
  bumpMap.anisotropy = anisotropy;

  return { map, roughnessMap, bumpMap };
}

/**
 * Generates Japanese yellow tactile paving block texture (tenji block ridges + tile seams).
 */
function createTactileBlockTexture(anisotropy: number, repeatY: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#c8a82e';
    ctx.fillRect(0, 0, 128, 128);

    // Tile seam border
    ctx.strokeStyle = 'rgba(20, 20, 10, 0.45)';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 2, 124, 124);

    // 4 raised guiding ridges
    for (let i = 0; i < 4; i++) {
      const x = 14 + i * 28;
      ctx.fillStyle = '#e5c647';
      ctx.fillRect(x, 10, 14, 108);
      ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
      ctx.fillRect(x + 12, 10, 3, 108);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, repeatY);
  tex.anisotropy = anisotropy;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates nighttime Japanese street storefront wall color + emissive textures
 * (convenience store strip, warm cafe/ramen windows, closed shutters, tiled upper walls).
 */
function createStorefrontWallTextures(
  anisotropy: number,
  repeatX: number
): { map: THREE.CanvasTexture; emissiveMap: THREE.CanvasTexture } {
  const w = 1024;
  const h = 384;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  const emCanvas = document.createElement('canvas');
  emCanvas.width = w;
  emCanvas.height = h;
  const eCtx = emCanvas.getContext('2d');

  if (ctx && eCtx) {
    ctx.fillStyle = '#182030';
    ctx.fillRect(0, 0, w, h);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, w, h);

    // Upper concrete/tile band
    ctx.fillStyle = '#222c3e';
    ctx.fillRect(0, 0, w, 148);
    ctx.strokeStyle = 'rgba(10, 15, 25, 0.45)';
    ctx.lineWidth = 2;
    for (let x = 0; x < w; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 36; y < 148; y += 36) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }

    // Section 1 (0..260): Closed steel shutter shop
    ctx.fillStyle = '#2c374b';
    ctx.fillRect(24, 168, 212, 212);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    for (let y = 178; y < 376; y += 12) {
      ctx.fillRect(24, y, 212, 3);
    }

    // Section 2 (260..620): Japanese convenience store fascia + bright interior window
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(268, 128, 336, 36);
    ctx.fillStyle = '#10b981';
    ctx.fillRect(268, 134, 336, 8);
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(268, 146, 336, 8);
    ctx.fillStyle = '#fb923c';
    ctx.fillRect(268, 156, 336, 6);

    eCtx.fillStyle = '#a7f3d0';
    eCtx.fillRect(268, 132, 336, 28);

    const konbiniGrad = ctx.createLinearGradient(0, 174, 0, 354);
    konbiniGrad.addColorStop(0, '#e0f2fe');
    konbiniGrad.addColorStop(0.55, '#bae6fd');
    konbiniGrad.addColorStop(1, '#38bdf8');
    ctx.fillStyle = konbiniGrad;
    ctx.fillRect(276, 174, 320, 172);
    eCtx.fillStyle = '#93c5fd';
    eCtx.fillRect(276, 174, 320, 172);

    // Shelves silhouette & mullions inside convenience store
    ctx.fillStyle = '#1e293b';
    eCtx.fillStyle = '#000000';
    for (const mx of [380, 488]) {
      ctx.fillRect(mx, 174, 8, 172);
      eCtx.fillRect(mx, 174, 8, 172);
    }
    ctx.fillRect(276, 294, 320, 18);
    eCtx.fillRect(276, 294, 320, 18);

    // Section 3 (630..1000): Warm late-night cafe / ramen shop with wooden lattice & noren
    const warmGrad = ctx.createLinearGradient(0, 174, 0, 344);
    warmGrad.addColorStop(0, '#fef08a');
    warmGrad.addColorStop(1, '#f97316');
    ctx.fillStyle = warmGrad;
    ctx.fillRect(654, 174, 326, 166);
    eCtx.fillStyle = '#fbbf24';
    eCtx.fillRect(654, 174, 326, 166);

    // Wooden lattice mullions
    ctx.fillStyle = '#291c14';
    eCtx.fillStyle = '#000000';
    for (let lx = 654; lx <= 980; lx += 54) {
      ctx.fillRect(lx, 174, 7, 166);
      eCtx.fillRect(lx, 174, 7, 166);
    }
    ctx.fillRect(654, 248, 326, 8);
    eCtx.fillRect(654, 248, 326, 8);

    // Dark indigo noren curtain across top of ramen window
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(654, 166, 326, 46);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(654, 166, 326, 46);
  }

  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.repeat.set(repeatX, 1);
  map.anisotropy = anisotropy;
  map.colorSpace = THREE.SRGBColorSpace;

  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.ClampToEdgeWrapping;
  emissiveMap.repeat.set(repeatX, 1);
  emissiveMap.anisotropy = anisotropy;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return { map, emissiveMap };
}

/**
 * Generates procedural Japanese vending machine front face + emissive glow texture.
 */
function createVendingMachineTextures(): {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
} {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 384;
  const ctx = canvas.getContext('2d');

  const emCanvas = document.createElement('canvas');
  emCanvas.width = 256;
  emCanvas.height = 384;
  const eCtx = emCanvas.getContext('2d');

  if (ctx && eCtx) {
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(0, 0, 256, 384);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, 256, 384);

    // Top illuminated display showcase
    ctx.fillStyle = '#e0f2fe';
    ctx.fillRect(16, 18, 224, 196);
    eCtx.fillStyle = '#bae6fd';
    eCtx.fillRect(16, 18, 224, 196);

    const bottleColors = ['#ef4444', '#3b82f6', '#22c55e', '#f59e0b', '#ec4899', '#06b6d4'];
    for (let row = 0; row < 3; row++) {
      const y = 30 + row * 60;
      for (let col = 0; col < 7; col++) {
        ctx.fillStyle = bottleColors[(row * 3 + col) % bottleColors.length];
        ctx.fillRect(26 + col * 29, y, 18, 36);
      }
      // Cold (blue) / Hot (red) indicator strip
      ctx.fillStyle = row === 2 ? '#ef4444' : '#0284c7';
      ctx.fillRect(22, y + 40, 212, 8);
      eCtx.fillStyle = row === 2 ? '#fca5a5' : '#7dd3fc';
      eCtx.fillRect(22, y + 40, 212, 8);
    }

    // Coin slot & selection panel
    ctx.fillStyle = '#334155';
    ctx.fillRect(172, 230, 62, 54);
    ctx.fillStyle = '#22c55e';
    ctx.fillRect(182, 240, 28, 12);
    eCtx.fillStyle = '#4ade80';
    eCtx.fillRect(182, 240, 28, 12);

    // Bottom pickup bin
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(24, 304, 208, 58);
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const emissiveMap = new THREE.CanvasTexture(emCanvas);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  return { map, emissiveMap };
}

/**
 * Generates crisp Japanese vertical neon projecting shop sign texture.
 */
function createNeonSignTexture(
  lines: string[],
  bgHex: string,
  accentHex: string,
  textHex: string
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, 128, 256);

    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, 112, 240);

    ctx.fillStyle = textHex;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const fontSize = lines.length >= 4 ? 42 : 48;
    ctx.font = `900 ${fontSize}px system-ui, sans-serif`;
    const step = 216 / lines.length;
    lines.forEach((ch, idx) => {
      ctx.fillText(ch, 64, 24 + step * (idx + 0.5));
    });
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createMilestoneMarkerTexture(label: string, accentHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = accentHex;
    ctx.fillRect(0, 0, 512, 14);
    ctx.fillRect(0, 114, 512, 14);

    ctx.fillStyle = '#ffffff';
    ctx.font = '900 56px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 256, 66);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Generates radial soft glow sprite texture for street lamp halos.
 */
function createGlowHaloTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, 'rgba(255, 230, 170, 0.95)');
    grad.addColorStop(0.35, 'rgba(255, 180, 90, 0.42)');
    grad.addColorStop(1, 'rgba(255, 150, 60, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createNightSkyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenith: { value: new THREE.Color(0x040914) },
      uMid: { value: new THREE.Color(0x0d1b36) },
      uHorizon: { value: new THREE.Color(0x22304c) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      varying vec3 vDir;
      void main() {
        float h = clamp(normalize(vDir).y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.25, h));
        col = mix(col, uZenith, smoothstep(0.2, 0.78, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

function createStationSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Deep navy station fascia background
    ctx.fillStyle = '#0b1d3a';
    ctx.fillRect(0, 0, 1024, 256);

    // Classic Japanese railway emerald-green line stripe
    ctx.fillStyle = '#10b981';
    ctx.fillRect(0, 0, 1024, 34);
    ctx.fillRect(0, 222, 1024, 34);

    // White glowing inner frame
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = 4;
    ctx.strokeRect(14, 44, 996, 168);

    // Left railway emblem badge
    ctx.fillStyle = '#10b981';
    ctx.fillRect(42, 68, 120, 120);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 52px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('駅', 102, 114);
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.fillText('STA.', 102, 164);

    // Main station name (Japanese)
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 82px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('雨ヶ丘駅  北口', 540, 112);

    // English subtitle + GOAL indicator
    ctx.fillStyle = '#a7f3d0';
    ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.fillText('AMAGAOKA STATION   •   改札入口 / GOAL', 540, 176);

    // Right bright GOAL arrow badge
    ctx.fillStyle = '#facc15';
    ctx.fillRect(862, 68, 120, 120);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 34px system-ui, sans-serif';
    ctx.fillText('GOAL', 922, 108);
    ctx.font = 'bold 46px system-ui, sans-serif';
    ctx.fillText('↓', 922, 156);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createVerticalStationPylonTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#064e3b';
    ctx.fillRect(0, 0, 128, 512);
    ctx.fillStyle = '#10b981';
    ctx.fillRect(0, 0, 14, 512);
    ctx.fillRect(114, 0, 14, 512);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 58px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const chars = ['雨', 'ヶ', '丘', '駅'];
    chars.forEach((ch, idx) => {
      ctx.fillText(ch, 64, 78 + idx * 82);
    });

    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 30px system-ui, sans-serif';
    ctx.fillText('GOAL', 64, 442);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDepartureBoardTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, 512, 128);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 506, 122);

    ctx.fillStyle = '#34d399';
    ctx.font = 'bold 34px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText('1番線  各駅停車  まもなく発車', 22, 42);

    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 32px ui-monospace, monospace';
    ctx.fillText('終電  LAST TRAIN   → 改札へ', 22, 92);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createBuildingWindowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const rand = createSeededRand(7741);
  if (ctx) {
    ctx.fillStyle = '#0c1322';
    ctx.fillRect(0, 0, 128, 256);
    for (let r = 0; r < 14; r++) {
      for (let c = 0; c < 6; c++) {
        if (rand() > 0.45) {
          ctx.fillStyle = rand() > 0.4 ? '#fef08a' : '#bae6fd';
          ctx.fillRect(c * 21 + 5, r * 18 + 4, 11, 10);
        }
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Phase 3 Rainy-Night Japanese Sidewalk World:
 * - Gradient night sky dome + PMREM environment reflection for wet puddles & vinyl umbrella
 * - Procedural wet asphalt + puddle roughness maps, yellow tactile paving, storefront walls
 * - InstancedMesh urban landmarks: warm street lamps + halos, guard pipes, glowing vending
 *   machines, shop signs, street shrubs, and background city skyline
 * - 2 dynamic warm PointLights tracking the nearest street lamps around the player
 */
export class SidewalkWorld {
  public readonly group = new THREE.Group();
  public readonly envMap: THREE.Texture;

  private readonly envRT: THREE.WebGLRenderTarget;
  private readonly scrollingGroup = new THREE.Group();
  private readonly goalGroup = new THREE.Group();
  private readonly milestoneGroup = new THREE.Group();
  private readonly skyDome: THREE.Mesh;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly lampLights: THREE.PointLight[] = [];

  private endlessMode = false;
  private scrollOffsetZ = 0;
  private readonly scrollStepZ = 128; // Exact multiple of lampInterval (16m * 8)

  constructor(renderer: THREE.WebGLRenderer, anisotropy: number) {
    const wCfg = GAME_CONFIG.world;
    const totalLen = 448; // 3.5 * 128m: covers 300m course cleanly & wraps seamlessly in Endless
    const centerZ = -totalLen * 0.5 + 32;
    const halfSidewalk = wCfg.sidewalkWidth * 0.5;

    this.group.add(this.scrollingGroup);
    this.group.add(this.goalGroup);
    this.group.add(this.milestoneGroup);

    // 1. Night Sky Dome & PMREM Environment Map
    const skyGeo = new THREE.SphereGeometry(125, 24, 16);
    this.skyMat = createNightSkyMaterial();
    this.skyDome = new THREE.Mesh(skyGeo, this.skyMat);
    this.group.add(this.skyDome);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(30, 16, 12), createNightSkyMaterial()));
    // Warm streetlamp & neon bounce blobs in environment map so wet puddles gleam warmly
    const warmBlobMat = new THREE.MeshBasicMaterial({ color: 0xffb347 });
    const coolBlobMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const pinkBlobMat = new THREE.MeshBasicMaterial({ color: 0xf472b6 });
    const blobGeo = new THREE.SphereGeometry(3.2, 8, 8);
    const b1 = new THREE.Mesh(blobGeo, warmBlobMat);
    b1.position.set(8, 12, -14);
    const b2 = new THREE.Mesh(blobGeo, warmBlobMat);
    b2.position.set(-10, 10, -8);
    const b3 = new THREE.Mesh(blobGeo, coolBlobMat);
    b3.position.set(-12, 6, -16);
    const b4 = new THREE.Mesh(blobGeo, pinkBlobMat);
    b4.position.set(-11, 8, -22);
    envScene.add(b1, b2, b3, b4);
    this.envRT = pmrem.fromScene(envScene, 0.06);
    this.envMap = this.envRT.texture;
    disposeObject3D(envScene);
    pmrem.dispose();

    // 2. Wet Sidewalk with Puddle Roughness + Bump Map
    const sidewalkTex = createWetAsphaltTextures(anisotropy, 1, totalLen / 8, '#232a37', true);
    const sidewalkGeo = new THREE.PlaneGeometry(wCfg.sidewalkWidth, totalLen);
    sidewalkGeo.rotateX(-Math.PI / 2);
    const sidewalkMat = new THREE.MeshStandardMaterial({
      map: sidewalkTex.map,
      roughnessMap: sidewalkTex.roughnessMap,
      bumpMap: sidewalkTex.bumpMap,
      bumpScale: 0.015,
      roughness: 1.0,
      metalness: 0.25,
      envMapIntensity: 1.5,
    });
    const sidewalk = new THREE.Mesh(sidewalkGeo, sidewalkMat);
    sidewalk.position.set(0, 0, centerZ);
    this.scrollingGroup.add(sidewalk);

    // 3. Japanese Yellow Tactile Paving Strip (Tenji Blocks; 0.32m divides 128m wrap cleanly)
    const tactileGeo = new THREE.PlaneGeometry(0.3, totalLen);
    tactileGeo.rotateX(-Math.PI / 2);
    const tactileMat = new THREE.MeshStandardMaterial({
      map: createTactileBlockTexture(anisotropy, totalLen / 0.32),
      roughness: 0.38,
      metalness: 0.12,
    });
    const tactile = new THREE.Mesh(tactileGeo, tactileMat);
    tactile.position.set(-0.48, 0.004, centerZ);
    this.scrollingGroup.add(tactile);

    // 4. Left Storefront / Urban Wall with glowing windows (x = -1.2)
    const wallTex = createStorefrontWallTextures(anisotropy, totalLen / 16);
    const wallGeo = new THREE.BoxGeometry(0.6, 3.9, totalLen);
    const wallMat = new THREE.MeshStandardMaterial({
      map: wallTex.map,
      emissive: 0xffffff,
      emissiveMap: wallTex.emissiveMap,
      emissiveIntensity: 0.72,
      roughness: 0.68,
      metalness: 0.08,
    });
    const leftWall = new THREE.Mesh(wallGeo, wallMat);
    leftWall.position.set(-halfSidewalk - 0.3, 1.95, centerZ);
    this.scrollingGroup.add(leftWall);

    // 5. Right Curb + Roadside Gutter Puddle Strip + Wet Reflective Roadway
    const curbGeo = new THREE.BoxGeometry(0.22, 0.16, totalLen);
    const curbMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.52 });
    const curb = new THREE.Mesh(curbGeo, curbMat);
    curb.position.set(halfSidewalk + 0.11, 0.04, centerZ);
    this.scrollingGroup.add(curb);

    const roadTex = createWetAsphaltTextures(anisotropy, 1.5, totalLen / 8, '#141923', true);
    const roadGeo = new THREE.PlaneGeometry(wCfg.roadWidth, totalLen);
    roadGeo.rotateX(-Math.PI / 2);
    const roadMat = new THREE.MeshStandardMaterial({
      map: roadTex.map,
      roughnessMap: roadTex.roughnessMap,
      bumpMap: roadTex.bumpMap,
      bumpScale: 0.014,
      roughness: 0.9,
      metalness: 0.36,
      envMapIntensity: 1.7,
    });
    const road = new THREE.Mesh(roadGeo, roadMat);
    road.position.set(halfSidewalk + 0.22 + wCfg.roadWidth * 0.5, -0.06, centerZ);
    this.scrollingGroup.add(road);

    // Mirror-gloss roadside gutter puddle strip right beside the curb where cars splash
    const gutterPuddleGeo = new THREE.PlaneGeometry(0.75, totalLen);
    gutterPuddleGeo.rotateX(-Math.PI / 2);
    const gutterPuddleMat = new THREE.MeshStandardMaterial({
      color: 0x0c1829,
      roughness: 0.04,
      metalness: 0.68,
      envMapIntensity: 2.1,
      transparent: true,
      opacity: 0.62,
    });
    const gutterPuddle = new THREE.Mesh(gutterPuddleGeo, gutterPuddleMat);
    gutterPuddle.position.set(halfSidewalk + 0.62, -0.055, centerZ);
    this.scrollingGroup.add(gutterPuddle);

    const lineGeo = new THREE.PlaneGeometry(0.14, totalLen);
    lineGeo.rotateX(-Math.PI / 2);
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xcbd5e1 });
    const roadLine = new THREE.Mesh(lineGeo, lineMat);
    roadLine.position.set(halfSidewalk + 0.48, -0.051, centerZ);
    this.scrollingGroup.add(roadLine);

    // 6. Instanced Urban Props (Lamps + Halos, Guard Pipes, Vending Machines, Neon Signs, Skyline)
    this.buildStreetLamps(totalLen, halfSidewalk, wCfg.lampInterval);
    this.buildGuardPipes(totalLen, halfSidewalk, wCfg.lampInterval);
    this.buildVendingMachinesAndSigns(totalLen, halfSidewalk);
    this.buildBackgroundSkyline(totalLen, halfSidewalk, wCfg.roadWidth);
    this.buildDistanceMilestones(wCfg.sidewalkWidth, wCfg.goalDistance);
    this.buildStationGoal(halfSidewalk, wCfg.sidewalkWidth, wCfg.goalDistance);

    // 7. Dynamic warm PointLights tracking the 2 nearest street lamps around the player
    if (GAME_CONFIG.graphics.enableDynamicLampLights) {
      for (let i = 0; i < 2; i++) {
        const light = new THREE.PointLight(0xffb866, 6.5, 16, 1.8);
        light.position.set(halfSidewalk - 0.15, 4.1, -i * wCfg.lampInterval);
        this.group.add(light);
        this.lampLights.push(light);
      }
    }
  }

  public setEndlessMode(endless: boolean): void {
    this.endlessMode = endless;
    this.scrollOffsetZ = 0;
    this.scrollingGroup.position.z = 0;
    this.goalGroup.visible = !endless;
    this.milestoneGroup.visible = !endless;
  }

  public setStormAtmosphere(isStorm: boolean, lightningFlash = 0): void {
    const u = this.skyMat.uniforms;
    if (isStorm) {
      u.uZenith.value.setHex(0x03060d).lerp(new THREE.Color(0x94a3b8), lightningFlash * 0.65);
      u.uMid.value.setHex(0x0a1326).lerp(new THREE.Color(0xcbd5e1), lightningFlash * 0.55);
      u.uHorizon.value.setHex(0x18253d).lerp(new THREE.Color(0xe2e8f0), lightningFlash * 0.5);
    } else {
      u.uZenith.value.setHex(0x040914);
      u.uMid.value.setHex(0x0d1b36);
      u.uHorizon.value.setHex(0x22304c);
    }
  }

  public update(focusX: number, focusZ: number): void {
    this.skyDome.position.set(focusX, 0, focusZ);

    // Seamless infinite scrolling in Endless mode
    if (this.endlessMode) {
      while (focusZ < this.scrollOffsetZ - this.scrollStepZ) {
        this.scrollOffsetZ -= this.scrollStepZ;
        this.scrollingGroup.position.z = this.scrollOffsetZ;
      }
    }

    if (this.lampLights.length > 0) {
      const interval = GAME_CONFIG.world.lampInterval;
      const halfSidewalk = GAME_CONFIG.world.sidewalkWidth * 0.5;
      const nearestIdx = Math.round((12 - focusZ) / interval);
      const z0 = 12 - nearestIdx * interval;
      const z1 = 12 - (nearestIdx + 1) * interval;
      this.lampLights[0].position.set(halfSidewalk - 0.15, 4.15, z0);
      if (this.lampLights[1]) {
        this.lampLights[1].position.set(halfSidewalk - 0.15, 4.15, z1);
      }
    }
  }

  public dispose(): void {
    disposeObject3D(this.group);
    this.envRT.dispose();
  }

  private buildStreetLamps(totalLen: number, halfSidewalk: number, interval: number): void {
    const count = Math.floor(totalLen / interval);
    const poleGeo = new THREE.CylinderGeometry(0.055, 0.075, 4.4, 6);
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.55,
      roughness: 0.45,
    });
    const headGeo = new THREE.BoxGeometry(0.55, 0.12, 0.22);
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xffe4b5,
      emissive: 0xffb347,
      emissiveIntensity: 2.5,
    });
    const haloGeo = new THREE.PlaneGeometry(2.3, 2.3);
    const haloMat = new THREE.MeshBasicMaterial({
      map: createGlowHaloTexture(),
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const poles = new THREE.InstancedMesh(poleGeo, poleMat, count);
    const heads = new THREE.InstancedMesh(headGeo, headMat, count);
    const halos = new THREE.InstancedMesh(haloGeo, haloMat, count);
    const dummy = new THREE.Object3D();

    for (let i = 0; i < count; i++) {
      const z = 12 - i * interval;
      dummy.position.set(halfSidewalk + 0.16, 2.2, z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      dummy.position.set(halfSidewalk - 0.12, 4.35, z);
      dummy.updateMatrix();
      heads.setMatrixAt(i, dummy.matrix);

      dummy.position.set(halfSidewalk - 0.12, 4.25, z);
      dummy.updateMatrix();
      halos.setMatrixAt(i, dummy.matrix);
    }
    poles.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    halos.instanceMatrix.needsUpdate = true;
    this.scrollingGroup.add(poles, heads, halos);
  }

  private buildGuardPipes(totalLen: number, halfSidewalk: number, interval: number): void {
    const segCount = Math.floor(totalLen / interval);
    const railGeo = new THREE.CylinderGeometry(0.035, 0.035, 3.8, 6);
    railGeo.rotateX(Math.PI / 2);
    const postGeo = new THREE.CylinderGeometry(0.035, 0.04, 0.72, 6);
    const pipeMat = new THREE.MeshStandardMaterial({
      color: 0xdbe4ee,
      roughness: 0.35,
      metalness: 0.3,
    });

    const rails = new THREE.InstancedMesh(railGeo, pipeMat, segCount * 2);
    const posts = new THREE.InstancedMesh(postGeo, pipeMat, segCount * 2);
    const dummy = new THREE.Object3D();

    let rIdx = 0;
    let pIdx = 0;
    for (let i = 0; i < segCount; i++) {
      const midZ = 12 - i * interval - interval * 0.5;
      const x = halfSidewalk + 0.14;
      for (const y of [0.38, 0.68]) {
        dummy.position.set(x, y, midZ);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        rails.setMatrixAt(rIdx++, dummy.matrix);
      }
      for (const dz of [-1.8, 1.8]) {
        dummy.position.set(x, 0.36, midZ + dz);
        dummy.updateMatrix();
        posts.setMatrixAt(pIdx++, dummy.matrix);
      }
    }
    rails.instanceMatrix.needsUpdate = true;
    posts.instanceMatrix.needsUpdate = true;
    this.scrollingGroup.add(rails, posts);
  }

  private buildVendingMachinesAndSigns(totalLen: number, halfSidewalk: number): void {
    const step = this.scrollStepZ; // 128m exact period so Endless Z-wrap has zero pop-in

    // Vending machines recessed slightly along the left wall (strictly periodic every 128m)
    const vmTileOffsets = [-12, -44, -78, -110];
    const vmPositions: number[] = [];
    for (let base = 0; base > -totalLen + 32; base -= step) {
      for (const off of vmTileOffsets) {
        const z = base + off;
        if (z <= 24 && z > -totalLen + 32) {
          vmPositions.push(z);
        }
      }
    }

    if (vmPositions.length > 0) {
      const bodyGeo = new THREE.BoxGeometry(0.45, 1.88, 1.15);
      const bodyMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        roughness: 0.35,
        metalness: 0.2,
      });
      const vmTex = createVendingMachineTextures();
      const frontGeo = new THREE.PlaneGeometry(1.06, 1.76);
      frontGeo.rotateY(Math.PI / 2);
      const frontMat = new THREE.MeshStandardMaterial({
        map: vmTex.map,
        emissive: 0xffffff,
        emissiveMap: vmTex.emissiveMap,
        emissiveIntensity: 1.5,
        roughness: 0.22,
      });

      const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, vmPositions.length);
      const fronts = new THREE.InstancedMesh(frontGeo, frontMat, vmPositions.length);
      const dummy = new THREE.Object3D();

      vmPositions.forEach((z, idx) => {
        dummy.position.set(-halfSidewalk - 0.08, 0.94, z);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        bodies.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(-halfSidewalk + 0.155, 0.94, z);
        dummy.updateMatrix();
        fronts.setMatrixAt(idx, dummy.matrix);
      });
      bodies.instanceMatrix.needsUpdate = true;
      fronts.instanceMatrix.needsUpdate = true;
      this.scrollingGroup.add(bodies, fronts);
    }

    // Overhead projecting Japanese neon shop signs along the left storefront wall (periodic every 128m)
    const signConfigs = [
      { lines: ['ラ', 'ー', 'メ', 'ン'], bg: '#450a0a', accent: '#f97316', text: '#fef08a' },
      { lines: ['喫', '茶', '店'], bg: '#082f49', accent: '#38bdf8', text: '#e0f2fe' },
      { lines: ['24H', '薬', '局'], bg: '#064e3b', accent: '#34d399', text: '#ecfdf5' },
      { lines: ['酒', 'B', 'A', 'R'], bg: '#3b0764', accent: '#f472b6', text: '#fdf2f8' },
    ];
    // 8 signs per 128m tile (2 of each type) so wrapping by -128m is 100% seamless
    const signTileSlots: { off: number; cfgIdx: number; y: number }[] = [
      { off: -6, cfgIdx: 0, y: 3.22 },
      { off: -22, cfgIdx: 1, y: 3.56 },
      { off: -38, cfgIdx: 2, y: 3.22 },
      { off: -54, cfgIdx: 3, y: 3.56 },
      { off: -70, cfgIdx: 0, y: 3.56 },
      { off: -86, cfgIdx: 1, y: 3.22 },
      { off: -102, cfgIdx: 2, y: 3.56 },
      { off: -118, cfgIdx: 3, y: 3.22 },
    ];
    const buckets: { z: number; y: number }[][] = signConfigs.map(() => []);
    for (let base = 0; base > -totalLen + 32; base -= step) {
      for (const slot of signTileSlots) {
        const z = base + slot.off;
        if (z <= 24 && z > -totalLen + 32) {
          buckets[slot.cfgIdx].push({ z, y: slot.y });
        }
      }
    }

    const frameGeo = new THREE.BoxGeometry(0.68, 1.32, 0.14);
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      metalness: 0.55,
      roughness: 0.4,
    });
    const faceGeo = new THREE.PlaneGeometry(0.64, 1.26);
    const dummy = new THREE.Object3D();

    signConfigs.forEach((cfg, bIdx) => {
      const slotList = buckets[bIdx];
      if (slotList.length === 0) return;
      const tex = createNeonSignTexture(cfg.lines, cfg.bg, cfg.accent, cfg.text);
      const faceMat = new THREE.MeshStandardMaterial({
        map: tex,
        emissive: 0xffffff,
        emissiveMap: tex,
        emissiveIntensity: 1.35,
        roughness: 0.25,
      });

      const frames = new THREE.InstancedMesh(frameGeo, frameMat, slotList.length);
      const faces = new THREE.InstancedMesh(faceGeo, faceMat, slotList.length);

      slotList.forEach(({ z, y }, idx) => {
        dummy.position.set(-halfSidewalk + 0.26, y, z);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        frames.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(-halfSidewalk + 0.26, y, z + 0.075);
        dummy.updateMatrix();
        faces.setMatrixAt(idx, dummy.matrix);
      });
      frames.instanceMatrix.needsUpdate = true;
      faces.instanceMatrix.needsUpdate = true;
      this.scrollingGroup.add(frames, faces);
    });
  }

  private buildDistanceMilestones(sidewalkWidth: number, goalDistance: number): void {
    const milestones = [
      { dist: 100, label: '駅まで 200m', accent: '#38bdf8' },
      { dist: 200, label: '駅まで 100m', accent: '#f59e0b' },
      { dist: 250, label: 'あと 50m！', accent: '#10b981' },
    ];
    for (const m of milestones) {
      if (m.dist >= goalDistance) continue;
      const tex = createMilestoneMarkerTexture(m.label, m.accent);
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      });
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(sidewalkWidth * 0.88, 0.52), mat);
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(0, 0.008, -m.dist);
      this.milestoneGroup.add(strip);
    }
  }

  private buildBackgroundSkyline(
    totalLen: number,
    halfSidewalk: number,
    roadWidth: number
  ): void {
    const rand = createSeededRand(3030);
    const step = this.scrollStepZ; // 128m exact period (8 slots of 16m each)
    const tileTemplate: { x: number; zOff: number; w: number; h: number; d: number }[] = [];

    for (let zOff = 0; zOff > -step; zOff -= 16) {
      // Left-side tall buildings behind the storefront wall
      tileTemplate.push({
        x: -halfSidewalk - 6.5 - rand() * 5,
        zOff,
        w: 8 + rand() * 5,
        h: 12 + rand() * 24,
        d: 10 + rand() * 4,
      });
      // Right-side buildings across the roadway
      tileTemplate.push({
        x: halfSidewalk + roadWidth + 5.5 + rand() * 6,
        zOff: zOff - 6,
        w: 8 + rand() * 6,
        h: 14 + rand() * 28,
        d: 10 + rand() * 4,
      });
    }

    const placements: { x: number; z: number; w: number; h: number; d: number }[] = [];
    for (let base = 16; base > -totalLen - 16; base -= step) {
      for (const b of tileTemplate) {
        const z = base + b.zOff;
        if (z <= 28 && z >= -totalLen - 20) {
          placements.push({ x: b.x, z, w: b.w, h: b.h, d: b.d });
        }
      }
    }

    const winTex = createBuildingWindowTexture();
    const bGeo = new THREE.BoxGeometry(1, 1, 1);
    const bMat = new THREE.MeshStandardMaterial({
      color: 0x162033,
      map: winTex,
      emissive: 0xffffff,
      emissiveMap: winTex,
      emissiveIntensity: 1.15,
      roughness: 0.65,
    });

    const buildings = new THREE.InstancedMesh(bGeo, bMat, placements.length);
    const dummy = new THREE.Object3D();
    placements.forEach((b, idx) => {
      dummy.position.set(b.x, b.h * 0.5, b.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(b.w, b.h, b.d);
      dummy.updateMatrix();
      buildings.setMatrixAt(idx, dummy.matrix);
    });
    buildings.instanceMatrix.needsUpdate = true;
    this.scrollingGroup.add(buildings);
  }

  private buildStationGoal(
    halfSidewalk: number,
    sidewalkWidth: number,
    goalDistance: number
  ): void {
    const goalGroup = this.goalGroup;
    goalGroup.position.set(0, 0, -goalDistance);

    const entranceWidth = sidewalkWidth + 1.4;
    const concourseDepth = 7.5;

    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.35,
      metalness: 0.45,
    });
    const accentStripeMat = new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x059669,
      emissiveIntensity: 1.5,
      roughness: 0.3,
    });
    const roofMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.5,
      metalness: 0.35,
    });
    const warmCeilingMat = new THREE.MeshStandardMaterial({
      color: 0xfff8e7,
      emissive: 0xffe4b5,
      emissiveIntensity: 2.3,
    });
    const concourseFloorMat = new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      roughness: 0.35,
      metalness: 0.12,
    });
    const concourseWallMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      emissive: 0xfef3c7,
      emissiveIntensity: 0.42,
      roughness: 0.55,
    });

    // 1. Wide overhanging station entrance pillars & emerald accent bands
    for (const side of [-1, 1]) {
      const px = side * (halfSidewalk + 0.22);
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.36, 4.4, 0.42), pillarMat);
      pillar.position.set(px, 2.2, 0.35);
      goalGroup.add(pillar);

      const band = new THREE.Mesh(new THREE.BoxGeometry(0.39, 0.42, 0.45), accentStripeMat);
      band.position.set(px, 1.55, 0.35);
      goalGroup.add(band);

      // Rear structural pillars inside concourse
      const rearPillar = new THREE.Mesh(new THREE.BoxGeometry(0.34, 4.4, 0.34), pillarMat);
      rearPillar.position.set(px, 2.2, -concourseDepth + 0.5);
      goalGroup.add(rearPillar);
    }

    // 2. Deep overhanging station roof canopy (shelters the entire entrance & concourse)
    const canopyRoof = new THREE.Mesh(
      new THREE.BoxGeometry(entranceWidth + 0.6, 0.42, concourseDepth + 1.6),
      roofMat
    );
    canopyRoof.position.set(0, 4.45, -concourseDepth * 0.5 + 0.4);
    goalGroup.add(canopyRoof);

    // Bright warm fluorescent ceiling strips under the canopy
    for (const zOff of [0.2, -1.8, -3.9, -5.8]) {
      const ceilingLight = new THREE.Mesh(
        new THREE.BoxGeometry(sidewalkWidth + 0.2, 0.08, 0.45),
        warmCeilingMat
      );
      ceilingLight.position.set(0, 4.2, zOff);
      goalGroup.add(ceilingLight);
    }

    // 3. Large illuminated Japanese station fascia signboard ("雨ヶ丘駅 北口 / GOAL")
    const signTex = createStationSignTexture();
    const signFrontMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissive: 0xffffff,
      emissiveMap: signTex,
      emissiveIntensity: 1.55,
      roughness: 0.25,
    });
    const signBox = new THREE.Mesh(
      new THREE.BoxGeometry(entranceWidth + 0.5, 1.15, 0.26),
      roofMat
    );
    signBox.position.set(0, 4.15, 0.85);
    goalGroup.add(signBox);

    const signFace = new THREE.Mesh(
      new THREE.PlaneGeometry(entranceWidth + 0.42, 1.06),
      signFrontMat
    );
    signFace.position.set(0, 4.15, 0.99);
    goalGroup.add(signFace);

    // 4. Tall glowing vertical station pylon on the right edge (visible from 70m+ away!)
    const pylonTex = createVerticalStationPylonTexture();
    const pylonMat = new THREE.MeshStandardMaterial({
      map: pylonTex,
      emissive: 0xffffff,
      emissiveMap: pylonTex,
      emissiveIntensity: 1.65,
      roughness: 0.25,
    });
    const pylonBody = new THREE.Mesh(new THREE.BoxGeometry(0.62, 3.6, 0.22), roofMat);
    pylonBody.position.set(halfSidewalk + 0.48, 6.2, 0.72);
    goalGroup.add(pylonBody);

    const pylonFace = new THREE.Mesh(new THREE.PlaneGeometry(0.58, 3.48), pylonMat);
    pylonFace.position.set(halfSidewalk + 0.48, 6.2, 0.84);
    goalGroup.add(pylonFace);

    // Top green railway beacon halo so you can spot the station through the rain from afar
    const beaconHalo = new THREE.Mesh(
      new THREE.PlaneGeometry(4.2, 4.2),
      new THREE.MeshBasicMaterial({
        map: createGlowHaloTexture(),
        color: 0x34d399,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    beaconHalo.position.set(0, 5.2, 0.95);
    goalGroup.add(beaconHalo);

    // 5. Classic round illuminated station clock centered above the archway
    const clockRim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.38, 0.38, 0.14, 20),
      roofMat
    );
    clockRim.rotation.x = Math.PI / 2;
    clockRim.position.set(0, 5.18, 0.92);
    goalGroup.add(clockRim);

    const clockFace = new THREE.Mesh(
      new THREE.CircleGeometry(0.32, 20),
      new THREE.MeshBasicMaterial({ color: 0xfefce8 })
    );
    clockFace.position.set(0, 5.18, 1.0);
    goalGroup.add(clockFace);

    const handMat = new THREE.MeshBasicMaterial({ color: 0x0f172a });
    const hourHand = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.16, 0.01), handMat);
    hourHand.position.set(-0.04, 5.22, 1.01);
    hourHand.rotation.z = 0.65;
    const minHand = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.24, 0.01), handMat);
    minHand.position.set(0.02, 5.26, 1.01);
    minHand.rotation.z = -0.25;
    goalGroup.add(hourHand, minHand);

    // 6. Glowing LED train departure board hanging inside the entrance
    const depTex = createDepartureBoardTexture();
    const depBoard = new THREE.Mesh(
      new THREE.PlaneGeometry(2.15, 0.54),
      new THREE.MeshStandardMaterial({
        map: depTex,
        emissive: 0xffffff,
        emissiveMap: depTex,
        emissiveIntensity: 1.45,
      })
    );
    depBoard.position.set(0, 3.12, -1.05);
    goalGroup.add(depBoard);

    // 7. Brightly lit dry station concourse floor, side walls, and back wall
    const concourseFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(entranceWidth + 0.4, concourseDepth),
      concourseFloorMat
    );
    concourseFloor.rotation.x = -Math.PI / 2;
    concourseFloor.position.set(0, 0.012, -concourseDepth * 0.5);
    goalGroup.add(concourseFloor);

    const backWall = new THREE.Mesh(
      new THREE.PlaneGeometry(entranceWidth + 0.6, 4.4),
      concourseWallMat
    );
    backWall.position.set(0, 2.2, -concourseDepth + 0.15);
    goalGroup.add(backWall);

    // Glowing yellow-green goal threshold bar on the ground at z = 0
    const thresholdBar = new THREE.Mesh(
      new THREE.PlaneGeometry(sidewalkWidth, 0.34),
      new THREE.MeshBasicMaterial({ color: 0xfde047 })
    );
    thresholdBar.rotation.x = -Math.PI / 2;
    thresholdBar.position.set(0, 0.018, 0.12);
    goalGroup.add(thresholdBar);

    // 8. Automatic Ticket Gates (改札機) inside the entrance with glowing green pass arrows
    const gateBodyMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.35,
      metalness: 0.55,
    });
    const gateTopMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.25,
      metalness: 0.65,
    });
    const gateArrowMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 2.6,
    });

    for (const gx of [-0.95, -0.32, 0.32, 0.95]) {
      const gateBody = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.92, 1.35), gateBodyMat);
      gateBody.position.set(gx, 0.46, -2.55);
      goalGroup.add(gateBody);

      const gateTop = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 1.38), gateTopMat);
      gateTop.position.set(gx, 0.94, -2.55);
      goalGroup.add(gateTop);

      const passLight = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.14, 0.06), gateArrowMat);
      passLight.position.set(gx, 0.82, -1.86);
      goalGroup.add(passLight);
    }

    // 9. Warm bright PointLight spilling out from the station entrance onto the rainy sidewalk
    const stationLight = new THREE.PointLight(0xfff1d6, 14, 28, 1.45);
    stationLight.position.set(0, 3.6, 0.4);
    goalGroup.add(stationLight);
  }
}
