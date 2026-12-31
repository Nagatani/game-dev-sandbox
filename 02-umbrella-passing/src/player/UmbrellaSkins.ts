import * as THREE from 'three';

export type UmbrellaSkinId =
  | 'clear_vinyl'
  | 'neon_cyber'
  | 'night_sakura'
  | 'starry_night'
  | 'crimson_wagasa'
  | 'royal_gold';

export interface UmbrellaSkinDef {
  id: UmbrellaSkinId;
  name: string;
  subtitle: string;
  cost: number;
  unlockHint: string;
  /** Preview swatch CSS gradient for UI */
  swatch: string;
  canopyColor: number;
  canopyOpacity: number;
  canopyRoughness: number;
  canopyMetalness: number;
  rimColor: number;
  rimEmissive: number;
  rimEmissiveIntensity: number;
  ribColor: number;
  ribCount: number;
  handleColor: number;
  pattern: 'droplets' | 'neon_grid' | 'sakura' | 'stars' | 'wagasa' | 'gold_shimmer';
}

export const UMBRELLA_SKINS: readonly UmbrellaSkinDef[] = [
  {
    id: 'clear_vinyl',
    name: 'クリアビニール',
    subtitle: '定番の透明ビニール傘',
    cost: 0,
    unlockHint: '初期装備',
    swatch: 'linear-gradient(135deg, #e0f2fe, #93c5fd)',
    canopyColor: 0xe0f2fe,
    canopyOpacity: 0.36,
    canopyRoughness: 0.1,
    canopyMetalness: 0.16,
    rimColor: 0xf8fafc,
    rimEmissive: 0x93c5fd,
    rimEmissiveIntensity: 0.28,
    ribColor: 0xe2e8f0,
    ribCount: 8,
    handleColor: 0xf8fafc,
    pattern: 'droplets',
  },
  {
    id: 'neon_cyber',
    name: 'ネオンシアン',
    subtitle: '雨夜に映える発光リム仕様',
    cost: 700,
    unlockHint: '700 雨粒 または Bランク以上達成',
    swatch: 'linear-gradient(135deg, #0ea5e9, #22d3ee)',
    canopyColor: 0x7dd3fc,
    canopyOpacity: 0.38,
    canopyRoughness: 0.08,
    canopyMetalness: 0.28,
    rimColor: 0x67e8f9,
    rimEmissive: 0x06b6d4,
    rimEmissiveIntensity: 1.05,
    ribColor: 0x38bdf8,
    ribCount: 8,
    handleColor: 0x0f172a,
    pattern: 'neon_grid',
  },
  {
    id: 'night_sakura',
    name: '夜桜ビニール',
    subtitle: '桜吹雪が舞う薄紅ドーム',
    cost: 1500,
    unlockHint: '1,500 雨粒 または 累計スマート15回',
    swatch: 'linear-gradient(135deg, #f9a8d4, #f472b6)',
    canopyColor: 0xfce7f3,
    canopyOpacity: 0.42,
    canopyRoughness: 0.12,
    canopyMetalness: 0.14,
    rimColor: 0xfbcfe8,
    rimEmissive: 0xf472b6,
    rimEmissiveIntensity: 0.72,
    ribColor: 0xf9a8d4,
    ribCount: 8,
    handleColor: 0xfdf2f8,
    pattern: 'sakura',
  },
  {
    id: 'starry_night',
    name: '星空ドーム',
    subtitle: '天の川が瞬く深い藍の傘',
    cost: 2400,
    unlockHint: '2,400 雨粒 または 最大8コンボ達成',
    swatch: 'linear-gradient(135deg, #312e81, #818cf8)',
    canopyColor: 0x818cf8,
    canopyOpacity: 0.46,
    canopyRoughness: 0.11,
    canopyMetalness: 0.22,
    rimColor: 0xe0e7ff,
    rimEmissive: 0x6366f1,
    rimEmissiveIntensity: 0.85,
    ribColor: 0xfde68a,
    ribCount: 8,
    handleColor: 0x1e1b4b,
    pattern: 'stars',
  },
  {
    id: 'crimson_wagasa',
    name: '紅和傘',
    subtitle: '十六本骨の雅な番傘',
    cost: 3600,
    unlockHint: '3,600 雨粒 または 豪雨モード完走',
    swatch: 'linear-gradient(135deg, #dc2626, #f59e0b)',
    canopyColor: 0xfca5a5,
    canopyOpacity: 0.56,
    canopyRoughness: 0.36,
    canopyMetalness: 0.08,
    rimColor: 0xfef3c7,
    rimEmissive: 0xef4444,
    rimEmissiveIntensity: 0.6,
    ribColor: 0xd97706,
    ribCount: 16,
    handleColor: 0x78350f,
    pattern: 'wagasa',
  },
  {
    id: 'royal_gold',
    name: 'ロイヤルゴールド',
    subtitle: 'Sランク達成者の証・黄金の傘',
    cost: 5500,
    unlockHint: '5,500 雨粒 または Sランク達成',
    swatch: 'linear-gradient(135deg, #facc15, #fef08a)',
    canopyColor: 0xfef9c3,
    canopyOpacity: 0.42,
    canopyRoughness: 0.09,
    canopyMetalness: 0.38,
    rimColor: 0xfef08a,
    rimEmissive: 0xfacc15,
    rimEmissiveIntensity: 1.15,
    ribColor: 0xfbbf24,
    ribCount: 12,
    handleColor: 0x422006,
    pattern: 'gold_shimmer',
  },
];

export function getUmbrellaSkin(id: UmbrellaSkinId): UmbrellaSkinDef {
  return UMBRELLA_SKINS.find((s) => s.id === id) ?? UMBRELLA_SKINS[0];
}

function createSeededRand(seedInit: number): () => number {
  let seed = seedInit;
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

/**
 * Generates a procedural radial/equirectangular vinyl canopy texture with rain droplets
 * and optional skin-specific motif (sakura petals, stars, neon rings, wagasa pattern).
 */
export function createCanopyTexture(skin: UmbrellaSkinDef): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const rand = createSeededRand(1337 + skin.id.length * 97);

  if (ctx) {
    // Base translucent wash
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);

    if (skin.pattern === 'neon_grid') {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
      ctx.lineWidth = 3;
      for (let y = 64; y < size; y += 72) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size, y);
        ctx.stroke();
      }
      for (let x = 0; x < size; x += 64) {
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, size);
        ctx.stroke();
      }
    } else if (skin.pattern === 'sakura') {
      const grad = ctx.createLinearGradient(0, 0, 0, size);
      grad.addColorStop(0, '#fff1f2');
      grad.addColorStop(1, '#fbcfe8');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);

      for (let i = 0; i < 42; i++) {
        const px = rand() * size;
        const py = 50 + rand() * (size - 80);
        const r = 7 + rand() * 10;
        const rot = rand() * Math.PI * 2;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(rot);
        ctx.fillStyle = rand() > 0.35 ? 'rgba(244, 114, 182, 0.72)' : 'rgba(255, 255, 255, 0.85)';
        ctx.beginPath();
        ctx.ellipse(0, 0, r, r * 0.52, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    } else if (skin.pattern === 'stars') {
      const grad = ctx.createLinearGradient(0, 0, 0, size);
      grad.addColorStop(0, '#1e1b4b');
      grad.addColorStop(1, '#4338ca');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);

      for (let i = 0; i < 95; i++) {
        const sx = rand() * size;
        const sy = rand() * size;
        const sr = 1.2 + rand() * 2.8;
        ctx.fillStyle = rand() > 0.3 ? 'rgba(254, 240, 138, 0.92)' : 'rgba(224, 242, 254, 0.88)';
        ctx.beginPath();
        ctx.arc(sx, sy, sr, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (skin.pattern === 'wagasa') {
      const grad = ctx.createLinearGradient(0, 0, 0, size);
      grad.addColorStop(0, '#991b1b');
      grad.addColorStop(0.75, '#dc2626');
      grad.addColorStop(0.86, '#fef3c7');
      grad.addColorStop(1, '#b91c1c');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);

      // Subtle concentric washi rings
      ctx.strokeStyle = 'rgba(254, 243, 199, 0.38)';
      ctx.lineWidth = 4;
      for (const y of [130, 260, 415]) {
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size, y);
        ctx.stroke();
      }
    } else if (skin.pattern === 'gold_shimmer') {
      const grad = ctx.createLinearGradient(0, 0, 0, size);
      grad.addColorStop(0, '#fef9c3');
      grad.addColorStop(0.7, '#fde047');
      grad.addColorStop(1, '#f59e0b');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);

      for (let i = 0; i < 60; i++) {
        const gx = rand() * size;
        const gy = rand() * size;
        const r = 2 + rand() * 4;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
        ctx.beginPath();
        ctx.arc(gx, gy, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Raindrop beads & subtle vertical rivulets on all canopies
    for (let i = 0; i < 120; i++) {
      const dx = rand() * size;
      const dy = rand() * size;
      const r = 1.6 + rand() * 3.6;

      // Short water rivulet streak
      if (rand() > 0.55) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
        ctx.lineWidth = Math.max(1, r * 0.45);
        ctx.beginPath();
        ctx.moveTo(dx, dy - 12 - rand() * 24);
        ctx.lineTo(dx, dy);
        ctx.stroke();
      }

      // Specular droplet bead
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.beginPath();
      ctx.ellipse(dx, dy, r * 0.8, r * 1.15, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
