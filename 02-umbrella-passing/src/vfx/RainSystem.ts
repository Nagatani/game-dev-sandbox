import * as THREE from 'three';
import { GAME_CONFIG } from '../config';

interface RippleRing {
  active: boolean;
  age: number;
  life: number;
  x: number;
  z: number;
  maxScale: number;
}

const BOX_W = 14;
const BOX_H = 10;
const BOX_D = 26;

/**
 * Rainy-night VFX system (2 draw calls total):
 * 1. Falling rain streaks around the player via LineSegments
 * 2. Expanding ground puddle splash ripples via InstancedMesh
 */
export class RainSystem {
  public readonly group = new THREE.Group();

  private readonly rainLines: THREE.LineSegments;
  private readonly positions: Float32Array;
  private readonly offsets: Float32Array;
  private readonly dropCount: number;

  private readonly rippleMesh: THREE.InstancedMesh | null = null;
  private readonly ripples: RippleRing[] = [];
  private rippleCursor = 0;
  private rippleSpawnAcc = 0;
  private readonly dummy = new THREE.Object3D();

  constructor() {
    const gCfg = GAME_CONFIG.graphics;
    this.dropCount = gCfg.highDensityRain ? 1100 : 480;

    // 1. Rain streaks (1 draw call)
    this.positions = new Float32Array(this.dropCount * 2 * 3);
    this.offsets = new Float32Array(this.dropCount * 3);

    for (let i = 0; i < this.dropCount; i++) {
      this.offsets[i * 3] = (Math.random() - 0.5) * BOX_W;
      this.offsets[i * 3 + 1] = Math.random() * BOX_H;
      this.offsets[i * 3 + 2] = -Math.random() * BOX_D + 3;
    }

    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: 0xcbe4ff,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, rainMat);
    this.rainLines.frustumCulled = false;
    this.group.add(this.rainLines);

    // 2. Ground puddle splash ripples (1 draw call)
    if (gCfg.enableRainRipples) {
      const maxRipples = gCfg.highDensityRain ? 90 : 40;
      const ringGeo = new THREE.RingGeometry(0.06, 0.09, 14);
      ringGeo.rotateX(-Math.PI / 2);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xbae6fd,
        transparent: true,
        opacity: 0.38,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      this.rippleMesh = new THREE.InstancedMesh(ringGeo, ringMat, maxRipples);
      this.rippleMesh.frustumCulled = false;

      for (let i = 0; i < maxRipples; i++) {
        this.ripples.push({
          active: false,
          age: 0,
          life: 0.45,
          x: 0,
          z: 0,
          maxScale: 1,
        });
        this.hideRipple(i);
      }
      this.rippleMesh.instanceMatrix.needsUpdate = true;
      this.group.add(this.rippleMesh);
    }
  }

  public update(
    focusX: number,
    focusZ: number,
    dt: number,
    windForceX = 0,
    stormIntensity = 0
  ): void {
    // 1. Update rain streaks (dynamic wind slant & faster downpour in Storm mode)
    const fallSpeed = 16.5 + stormIntensity * 5.0;
    const windX = -1.6 + windForceX * 6.2;
    const streakLen = 0.52 + stormIntensity * 0.22;

    const rainMat = this.rainLines.material as THREE.LineBasicMaterial;
    rainMat.opacity = 0.34 + stormIntensity * 0.16;

    for (let i = 0; i < this.dropCount; i++) {
      const oi = i * 3;
      this.offsets[oi] += windX * dt;
      this.offsets[oi + 1] -= fallSpeed * dt;

      if (this.offsets[oi + 1] < 0) {
        this.offsets[oi + 1] += BOX_H;
      }
      if (this.offsets[oi] < -BOX_W * 0.5) {
        this.offsets[oi] += BOX_W;
      } else if (this.offsets[oi] > BOX_W * 0.5) {
        this.offsets[oi] -= BOX_W;
      }

      const x = focusX + this.offsets[oi];
      const y = this.offsets[oi + 1];
      const z = focusZ + this.offsets[oi + 2];

      const pi = i * 6;
      this.positions[pi] = x;
      this.positions[pi + 1] = y;
      this.positions[pi + 2] = z;

      this.positions[pi + 3] = x - windX * 0.036;
      this.positions[pi + 4] = y + streakLen;
      this.positions[pi + 5] = z;
    }

    const posAttr = this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute;
    posAttr.needsUpdate = true;

    // 2. Update ground ripples
    if (!this.rippleMesh) return;

    const baseSpawnRate = GAME_CONFIG.graphics.highDensityRain ? 72 : 34;
    const spawnRate = baseSpawnRate * (1 + stormIntensity * 0.55);
    this.rippleSpawnAcc += dt * spawnRate;
    while (this.rippleSpawnAcc >= 1) {
      this.rippleSpawnAcc -= 1;
      const r = this.ripples[this.rippleCursor];
      this.rippleCursor = (this.rippleCursor + 1) % this.ripples.length;

      r.active = true;
      r.age = 0;
      r.life = 0.32 + Math.random() * 0.25;
      // Spread ripples across sidewalk & roadway ahead of player
      r.x = -1.1 + Math.random() * 6.8;
      r.z = focusZ - 1.2 - Math.random() * 20;
      r.maxScale = 1.2 + Math.random() * 1.4;
    }

    for (let i = 0; i < this.ripples.length; i++) {
      const r = this.ripples[i];
      if (!r.active) continue;
      r.age += dt;
      if (r.age >= r.life) {
        r.active = false;
        this.hideRipple(i);
        continue;
      }
      const t = r.age / r.life;
      const scale = 0.25 + t * r.maxScale;
      const y = r.x > 1.3 ? -0.048 : 0.012;
      this.dummy.position.set(r.x, y, r.z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(scale, 1, scale);
      this.dummy.updateMatrix();
      this.rippleMesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.rippleMesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.rainLines.geometry.dispose();
    (this.rainLines.material as THREE.Material).dispose();
    if (this.rippleMesh) {
      this.rippleMesh.geometry.dispose();
      (this.rippleMesh.material as THREE.Material).dispose();
    }
  }

  private hideRipple(index: number): void {
    if (!this.rippleMesh) return;
    this.dummy.position.set(0, -50, 0);
    this.dummy.scale.setScalar(0.0001);
    this.dummy.updateMatrix();
    this.rippleMesh.setMatrixAt(index, this.dummy.matrix);
  }
}
