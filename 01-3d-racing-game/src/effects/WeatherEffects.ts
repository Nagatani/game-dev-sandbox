import * as THREE from 'three';
import { WeatherType } from '../environment/Atmosphere';

const RAIN_DROP_COUNT = 850;
const RAIN_BOX_WIDTH = 68;
const RAIN_BOX_HEIGHT = 34;
const RAIN_BOX_DEPTH = 68;

/**
 * Lightweight 1-draw-call rain streak renderer centered around the active focus/camera.
 */
export class WeatherEffects {
  public readonly group = new THREE.Group();

  private readonly rainLines: THREE.LineSegments | null = null;
  private readonly positions: Float32Array | null = null;
  private readonly offsets: Float32Array | null = null;

  constructor(weather: WeatherType) {
    if (weather !== 'rain') return;

    const positions = new Float32Array(RAIN_DROP_COUNT * 2 * 3);
    const offsets = new Float32Array(RAIN_DROP_COUNT * 3);

    for (let i = 0; i < RAIN_DROP_COUNT; i++) {
      offsets[i * 3] = (Math.random() - 0.5) * RAIN_BOX_WIDTH;
      offsets[i * 3 + 1] = Math.random() * RAIN_BOX_HEIGHT;
      offsets[i * 3 + 2] = (Math.random() - 0.5) * RAIN_BOX_DEPTH;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));

    const material = new THREE.LineBasicMaterial({
      color: 0xcbe4ff,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });

    const lines = new THREE.LineSegments(geometry, material);
    lines.frustumCulled = false;
    this.group.add(lines);

    this.rainLines = lines;
    this.positions = positions;
    this.offsets = offsets;
  }

  public update(focus: THREE.Vector3, dt: number): void {
    if (!this.rainLines || !this.positions || !this.offsets) return;

    const fallSpeed = 48;
    const windX = -4.5;
    const streakLen = 1.65;

    for (let i = 0; i < RAIN_DROP_COUNT; i++) {
      const oi = i * 3;
      this.offsets[oi] += windX * dt;
      this.offsets[oi + 1] -= fallSpeed * dt;

      if (this.offsets[oi + 1] < 0) {
        this.offsets[oi + 1] += RAIN_BOX_HEIGHT;
      }
      if (this.offsets[oi] < -RAIN_BOX_WIDTH * 0.5) {
        this.offsets[oi] += RAIN_BOX_WIDTH;
      }

      const x = focus.x + this.offsets[oi];
      const y = focus.y + this.offsets[oi + 1] - 2;
      const z = focus.z + this.offsets[oi + 2];

      const pi = i * 6;
      this.positions[pi] = x;
      this.positions[pi + 1] = y;
      this.positions[pi + 2] = z;

      this.positions[pi + 3] = x - windX * 0.03;
      this.positions[pi + 4] = y + streakLen;
      this.positions[pi + 5] = z;
    }

    const attr = this.rainLines.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;
  }

  public dispose(): void {
    if (!this.rainLines) return;
    this.rainLines.geometry.dispose();
    (this.rainLines.material as THREE.Material).dispose();
  }
}
