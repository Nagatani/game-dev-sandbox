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
 * Generates paired color + roughness Canvas 2D textures for wet asphalt with glossy puddles.
 * Dark areas in roughnessMap act as mirror-like puddles reflecting warm street lamps & signs.
 */
function createWetAsphaltTextures(
  anisotropy: number,
  repeatX: number,
  repeatY: number,
  baseHex: string
): { map: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture } {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d');

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d');

  const rand = createSeededRand(9001);

  if (cCtx && rCtx) {
    cCtx.fillStyle = baseHex;
    cCtx.fillRect(0, 0, size, size);

    // Damp asphalt base roughness (~0.46)
    rCtx.fillStyle = '#787878';
    rCtx.fillRect(0, 0, size, size);

    // Fine aggregate grain
    for (let i = 0; i < 6500; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const s = rand() > 0.78 ? 3 : 2;
      const bright = rand() > 0.5;
      cCtx.fillStyle = bright ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)';
      cCtx.fillRect(x, y, s, s);

      rCtx.fillStyle = bright ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
      rCtx.fillRect(x, y, s, s);
    }

    // Irregular glossy rain puddles (low roughness = dark in roughnessMap)
    for (let p = 0; p < 10; p++) {
      const cx = rand() * size;
      const cy = rand() * size;
      const rx = 36 + rand() * 75;
      const ry = 45 + rand() * 110;

      const rGrad = rCtx.createRadialGradient(cx, cy, rx * 0.15, cx, cy, Math.max(rx, ry));
      rGrad.addColorStop(0, 'rgba(12,12,12,0.95)');
      rGrad.addColorStop(0.65, 'rgba(24,24,24,0.82)');
      rGrad.addColorStop(1, 'rgba(120,120,120,0)');
      rCtx.save();
      rCtx.scale(1, ry / rx);
      rCtx.fillStyle = rGrad;
      rCtx.beginPath();
      rCtx.arc(cx, cy * (rx / ry), rx, 0, Math.PI * 2);
      rCtx.fill();
      rCtx.restore();

      const cGrad = cCtx.createRadialGradient(cx, cy, rx * 0.1, cx, cy, Math.max(rx, ry));
      cGrad.addColorStop(0, 'rgba(8,14,24,0.34)');
      cGrad.addColorStop(1, 'rgba(8,14,24,0)');
      cCtx.save();
      cCtx.scale(1, ry / rx);
      cCtx.fillStyle = cGrad;
      cCtx.beginPath();
      cCtx.arc(cx, cy * (rx / ry), rx, 0, Math.PI * 2);
      cCtx.fill();
      cCtx.restore();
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

  return { map, roughnessMap };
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
 * Generates nighttime Japanese street storefront wall texture (tiles, shutters, soft warm windows).
 */
function createStorefrontWallTexture(anisotropy: number, repeatX: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = '#1b2230';
    ctx.fillRect(0, 0, 512, 256);

    // Concrete tile bands
    ctx.fillStyle = '#242d3e';
    ctx.fillRect(0, 0, 512, 92);
    ctx.strokeStyle = 'rgba(10,15,25,0.45)';
    ctx.lineWidth = 2;
    for (let x = 0; x < 512; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, 256);
      ctx.stroke();
    }

    // Closed shop shutter on left half
    ctx.fillStyle = '#2e384b';
    ctx.fillRect(24, 106, 176, 146);
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = 114; y < 252; y += 10) {
      ctx.fillRect(24, y, 176, 2);
    }

    // Softly lit convenience/cafe window on right half
    const winGrad = ctx.createLinearGradient(244, 104, 244, 236);
    winGrad.addColorStop(0, '#fde68a');
    winGrad.addColorStop(1, '#fb923c');
    ctx.fillStyle = winGrad;
    ctx.fillRect(244, 104, 210, 118);

    // Window mullions
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(346, 104, 8, 118);
    ctx.fillRect(244, 160, 210, 6);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(repeatX, 1);
  tex.anisotropy = anisotropy;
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

  private readonly skyDome: THREE.Mesh;
  private readonly lampLights: THREE.PointLight[] = [];

  constructor(renderer: THREE.WebGLRenderer, anisotropy: number) {
    const wCfg = GAME_CONFIG.world;
    const totalLen = wCfg.goalDistance + 90;
    const centerZ = -wCfg.goalDistance * 0.5 - 15;
    const halfSidewalk = wCfg.sidewalkWidth * 0.5;

    // 1. Night Sky Dome & PMREM Environment Map
    const skyGeo = new THREE.SphereGeometry(125, 24, 16);
    const skyMat = createNightSkyMaterial();
    this.skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.group.add(this.skyDome);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.add(new THREE.Mesh(new THREE.SphereGeometry(30, 16, 12), createNightSkyMaterial()));
    // Warm streetlamp bounce blobs in environment map so wet puddles gleam warmly
    const warmBlobMat = new THREE.MeshBasicMaterial({ color: 0xffb347 });
    const coolBlobMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    const blobGeo = new THREE.SphereGeometry(3.2, 8, 8);
    const b1 = new THREE.Mesh(blobGeo, warmBlobMat);
    b1.position.set(8, 12, -14);
    const b2 = new THREE.Mesh(blobGeo, warmBlobMat);
    b2.position.set(-10, 10, -8);
    const b3 = new THREE.Mesh(blobGeo, coolBlobMat);
    b3.position.set(-12, 6, -16);
    envScene.add(b1, b2, b3);
    this.envMap = pmrem.fromScene(envScene, 0.06).texture;
    pmrem.dispose();

    // 2. Wet Sidewalk with Puddle Roughness Map
    const sidewalkTex = createWetAsphaltTextures(anisotropy, 1, totalLen / 7.5, '#252c38');
    const sidewalkGeo = new THREE.PlaneGeometry(wCfg.sidewalkWidth, totalLen);
    sidewalkGeo.rotateX(-Math.PI / 2);
    const sidewalkMat = new THREE.MeshStandardMaterial({
      map: sidewalkTex.map,
      roughnessMap: sidewalkTex.roughnessMap,
      roughness: 1.0,
      metalness: 0.22,
      envMapIntensity: 1.35,
    });
    const sidewalk = new THREE.Mesh(sidewalkGeo, sidewalkMat);
    sidewalk.position.set(0, 0, centerZ);
    this.group.add(sidewalk);

    // 3. Japanese Yellow Tactile Paving Strip (Tenji Blocks)
    const tactileGeo = new THREE.PlaneGeometry(0.3, totalLen);
    tactileGeo.rotateX(-Math.PI / 2);
    const tactileMat = new THREE.MeshStandardMaterial({
      map: createTactileBlockTexture(anisotropy, totalLen / 0.35),
      roughness: 0.42,
      metalness: 0.1,
    });
    const tactile = new THREE.Mesh(tactileGeo, tactileMat);
    tactile.position.set(-0.48, 0.004, centerZ);
    this.group.add(tactile);

    // 4. Left Storefront / Urban Wall (x = -1.2)
    const wallTex = createStorefrontWallTexture(anisotropy, totalLen / 10);
    const wallGeo = new THREE.BoxGeometry(0.6, 3.8, totalLen);
    const wallMat = new THREE.MeshStandardMaterial({
      map: wallTex,
      roughness: 0.72,
      metalness: 0.08,
    });
    const leftWall = new THREE.Mesh(wallGeo, wallMat);
    leftWall.position.set(-halfSidewalk - 0.3, 1.9, centerZ);
    this.group.add(leftWall);

    // 5. Right Curb + Wet Reflective Roadway
    const curbGeo = new THREE.BoxGeometry(0.22, 0.16, totalLen);
    const curbMat = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.55 });
    const curb = new THREE.Mesh(curbGeo, curbMat);
    curb.position.set(halfSidewalk + 0.11, 0.04, centerZ);
    this.group.add(curb);

    const roadTex = createWetAsphaltTextures(anisotropy, 1.5, totalLen / 10, '#161b24');
    const roadGeo = new THREE.PlaneGeometry(wCfg.roadWidth, totalLen);
    roadGeo.rotateX(-Math.PI / 2);
    const roadMat = new THREE.MeshStandardMaterial({
      map: roadTex.map,
      roughnessMap: roadTex.roughnessMap,
      roughness: 0.9,
      metalness: 0.32,
      envMapIntensity: 1.55,
    });
    const road = new THREE.Mesh(roadGeo, roadMat);
    road.position.set(halfSidewalk + 0.22 + wCfg.roadWidth * 0.5, -0.06, centerZ);
    this.group.add(road);

    const lineGeo = new THREE.PlaneGeometry(0.14, totalLen);
    lineGeo.rotateX(-Math.PI / 2);
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xcbd5e1 });
    const roadLine = new THREE.Mesh(lineGeo, lineMat);
    roadLine.position.set(halfSidewalk + 0.48, -0.052, centerZ);
    this.group.add(roadLine);

    // 6. Instanced Urban Props (Lamps + Halos, Guard Pipes, Vending Machines, Shop Signs, Shrubs, Skyline)
    this.buildStreetLamps(totalLen, halfSidewalk, wCfg.lampInterval);
    this.buildGuardPipes(totalLen, halfSidewalk, wCfg.lampInterval);
    this.buildVendingMachinesAndSigns(totalLen, halfSidewalk);
    this.buildBackgroundSkyline(totalLen, halfSidewalk, wCfg.roadWidth);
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

  public update(focusX: number, focusZ: number): void {
    this.skyDome.position.set(focusX, 0, focusZ);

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
    this.envMap.dispose();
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
    this.group.add(poles, heads, halos);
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
    this.group.add(rails, posts);
  }

  private buildVendingMachinesAndSigns(totalLen: number, halfSidewalk: number): void {
    const rand = createSeededRand(5150);

    // Vending machines recessed slightly along the left wall
    const vmPositions: number[] = [];
    for (let z = -10; z > -totalLen + 40; z -= 24 + Math.floor(rand() * 14)) {
      vmPositions.push(z);
    }

    if (vmPositions.length > 0) {
      const bodyGeo = new THREE.BoxGeometry(0.45, 1.85, 1.15);
      const bodyMat = new THREE.MeshStandardMaterial({
        color: 0xe2e8f0,
        roughness: 0.35,
        metalness: 0.2,
      });
      const glowGeo = new THREE.BoxGeometry(0.06, 0.92, 0.96);
      const glowMat = new THREE.MeshStandardMaterial({
        color: 0xe0f2fe,
        emissive: 0x7dd3fc,
        emissiveIntensity: 1.9,
      });

      const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, vmPositions.length);
      const glows = new THREE.InstancedMesh(glowGeo, glowMat, vmPositions.length);
      const dummy = new THREE.Object3D();

      vmPositions.forEach((z, idx) => {
        dummy.position.set(-halfSidewalk - 0.08, 0.925, z);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        bodies.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(-halfSidewalk + 0.14, 1.18, z);
        dummy.updateMatrix();
        glows.setMatrixAt(idx, dummy.matrix);
      });
      bodies.instanceMatrix.needsUpdate = true;
      glows.instanceMatrix.needsUpdate = true;
      this.group.add(bodies, glows);
    }

    // Overhead projecting shop signs along the left storefront wall
    const signZList: number[] = [];
    for (let z = -6; z > -totalLen + 35; z -= 14 + Math.floor(rand() * 10)) {
      signZList.push(z);
    }

    if (signZList.length > 0) {
      const signGeo = new THREE.BoxGeometry(0.65, 1.05, 0.18);
      const signMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xffffff,
        emissiveIntensity: 1.35,
        roughness: 0.3,
      });
      const signs = new THREE.InstancedMesh(signGeo, signMat, signZList.length);
      const palette = [0xfb923c, 0x38bdf8, 0xf472b6, 0xfacc15, 0x34d399];
      const dummy = new THREE.Object3D();
      const color = new THREE.Color();

      signZList.forEach((z, idx) => {
        dummy.position.set(-halfSidewalk + 0.25, 3.15 + (idx % 2) * 0.35, z);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        signs.setMatrixAt(idx, dummy.matrix);
        color.setHex(palette[idx % palette.length]);
        signs.setColorAt(idx, color);
      });
      signs.instanceMatrix.needsUpdate = true;
      if (signs.instanceColor) signs.instanceColor.needsUpdate = true;
      this.group.add(signs);
    }
  }

  private buildBackgroundSkyline(
    totalLen: number,
    halfSidewalk: number,
    roadWidth: number
  ): void {
    const rand = createSeededRand(3030);
    const placements: { x: number; z: number; w: number; h: number; d: number }[] = [];

    for (let z = 10; z > -totalLen - 20; z -= 14) {
      // Left-side tall buildings behind the storefront wall
      placements.push({
        x: -halfSidewalk - 6.5 - rand() * 5,
        z,
        w: 8 + rand() * 5,
        h: 12 + rand() * 24,
        d: 10 + rand() * 4,
      });
      // Right-side buildings across the roadway
      placements.push({
        x: halfSidewalk + roadWidth + 5.5 + rand() * 6,
        z: z - 5,
        w: 8 + rand() * 6,
        h: 14 + rand() * 28,
        d: 10 + rand() * 4,
      });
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
    this.group.add(buildings);
  }

  private buildStationGoal(
    halfSidewalk: number,
    sidewalkWidth: number,
    goalDistance: number
  ): void {
    const goalGroup = new THREE.Group();
    goalGroup.position.set(0, 0, -goalDistance);

    const pillarMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.4,
      metalness: 0.5,
    });
    const canopyMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.6,
    });
    const warmStripMat = new THREE.MeshStandardMaterial({
      color: 0xfff3c4,
      emissive: 0xffd27d,
      emissiveIntensity: 2.2,
    });

    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.8, 0.24), pillarMat);
      pillar.position.set(side * (halfSidewalk + 0.05), 1.9, 0);
      goalGroup.add(pillar);
    }
    const header = new THREE.Mesh(
      new THREE.BoxGeometry(sidewalkWidth + 0.6, 0.72, 0.55),
      canopyMat
    );
    header.position.set(0, 3.55, 0);
    goalGroup.add(header);

    const lightBar = new THREE.Mesh(
      new THREE.BoxGeometry(sidewalkWidth + 0.2, 0.1, 0.6),
      warmStripMat
    );
    lightBar.position.set(0, 3.16, 0);
    goalGroup.add(lightBar);

    this.group.add(goalGroup);
  }
}
