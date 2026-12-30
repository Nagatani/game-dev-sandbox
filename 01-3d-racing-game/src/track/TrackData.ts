import * as THREE from 'three';
import { GAME_CONFIG, SUNSET_COAST_THEME, TrackTheme } from '../config';

export interface TrackDefinition {
  id: string;
  name: string;
  theme: TrackTheme;
  controlPoints: [number, number, number][];
  roadWidth: number;
  curbWidth: number;
  shoulderWidth: number;
  samples: number;
  checkpointCount: number;
  sceneryStyle?: 'coastal' | 'city' | 'highway' | 'offroad' | 'circuit';
  roadStyle?: 'asphalt' | 'highway' | 'dirt';
}

export interface TrackSample {
  index: number;
  t: number;
  distance: number;
  position: THREE.Vector3;
  /** 3D unit tangent along the road (includes slope) */
  tangent: THREE.Vector3;
  /** Horizontal unit vector pointing to the right of the road */
  right: THREE.Vector3;
  /** 3D unit surface normal perpendicular to tangent & right */
  normal: THREE.Vector3;
}

export interface TrackCheckpoint {
  index: number;
  t: number;
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  normal: THREE.Vector3;
  width: number;
}

/**
 * ~2.1 km coastal arcade circuit (~42-55s per lap at arcade speeds) featuring:
 * - Long home straight
 * - Flowing uphill S-curves onto a coastal bluff (+13m elevation)
 * - Sweeping panoramic crest & downhill hairpin
 * - Fast seaside back straight + technical final chicane
 */
export const DEFAULT_CIRCUIT_TRACK: TrackDefinition = {
  id: 'sunset-bay-circuit',
  name: 'Sunset Bay Circuit',
  theme: SUNSET_COAST_THEME,
  roadWidth: GAME_CONFIG.track.roadWidth,
  curbWidth: GAME_CONFIG.track.curbWidth,
  shoulderWidth: GAME_CONFIG.track.shoulderWidth,
  samples: GAME_CONFIG.track.samples,
  checkpointCount: GAME_CONFIG.track.checkpointCount,
  controlPoints: [
    [0, 0, 140],        // Home straight start
    [0, 0, -40],        // Home straight end
    [0, 1.5, -180],     // Fast entry into Turn 1
    [65, 5.5, -280],    // Uphill Turn 1
    [175, 10.5, -305],  // High coastal crest
    [275, 13.0, -240],  // Gentle S-curve entry (peak elevation)
    [310, 10.0, -130],  // S-curve mid
    [240, 6.5, -55],    // S-curve exit
    [245, 5.0, 55],     // Mid straight
    [355, 8.0, 125],    // Uphill approach to hairpin
    [405, 6.0, 225],    // Wide hairpin apex
    [320, 2.0, 300],    // Downhill hairpin exit
    [210, 0.5, 255],    // Back chicane left
    [135, 1.5, 315],    // Back chicane right
    [35, 0.5, 275],     // Final sweeping corner
    [0, 0, 215],        // Return to home straight
  ],
};

const WORLD_UP = new THREE.Vector3(0, 1, 0);

export class TrackData {
  public readonly definition: TrackDefinition;
  public readonly curve: THREE.CatmullRomCurve3;
  public readonly samples: TrackSample[];
  public readonly checkpoints: TrackCheckpoint[];
  public readonly totalLength: number;

  public readonly halfRoadWidth: number;
  public readonly curbOuterOffset: number;
  public readonly wallOffset: number;
  public readonly center = new THREE.Vector3();
  public readonly boundingRadius: number;
  private readonly elevationOffset: number;

  constructor(definition: TrackDefinition = DEFAULT_CIRCUIT_TRACK) {
    this.definition = definition;
    this.halfRoadWidth = definition.roadWidth * 0.5;
    this.curbOuterOffset = this.halfRoadWidth + definition.curbWidth;
    this.wallOffset = this.halfRoadWidth + definition.shoulderWidth;

    const points = definition.controlPoints.map(
      ([x, y, z]) => new THREE.Vector3(x, y, z)
    );
    this.curve = new THREE.CatmullRomCurve3(points, true, 'centripetal', 0.5);
    this.totalLength = this.curve.getLength();

    // Prevent Catmull-Rom undershoot from dipping below ground level (y < 0)
    let minY = Infinity;
    for (let i = 0; i < definition.samples; i++) {
      const y = this.curve.getPointAt(i / definition.samples).y;
      if (y < minY) minY = y;
    }
    this.elevationOffset = minY < 0 ? -minY : 0;

    this.samples = this.buildSamples(definition.samples);
    this.checkpoints = this.buildCheckpoints(definition.checkpointCount);

    // Compute horizontal center & radius for coastal terrain sizing
    let sumX = 0;
    let sumZ = 0;
    for (const s of this.samples) {
      sumX += s.position.x;
      sumZ += s.position.z;
    }
    this.center.set(sumX / this.samples.length, 0, sumZ / this.samples.length);

    let maxR = 0;
    for (const s of this.samples) {
      const r = Math.hypot(s.position.x - this.center.x, s.position.z - this.center.z);
      if (r > maxR) maxR = r;
    }
    this.boundingRadius = maxR;
  }

  public getSpawnTransform(lateralOffset = 0, progressOffset = 0): {
    position: THREE.Vector3;
    heading: number;
    normal: THREE.Vector3;
  } {
    const t = ((progressOffset % 1) + 1) % 1;
    const position = this.curve.getPointAt(t);
    position.y += this.elevationOffset;
    const tangent = this.curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, WORLD_UP).normalize();
    const normal = new THREE.Vector3().crossVectors(right, tangent).normalize();

    position.addScaledVector(right, lateralOffset);
    const heading = Math.atan2(-tangent.x, -tangent.z);

    return { position, heading, normal };
  }

  private buildSamples(count: number): TrackSample[] {
    const result: TrackSample[] = [];
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const position = this.curve.getPointAt(t);
      position.y += this.elevationOffset;
      const tangent = this.curve.getTangentAt(t).normalize();
      const right = new THREE.Vector3().crossVectors(tangent, WORLD_UP).normalize();
      const normal = new THREE.Vector3().crossVectors(right, tangent).normalize();

      result.push({
        index: i,
        t,
        distance: t * this.totalLength,
        position,
        tangent,
        right,
        normal,
      });
    }
    return result;
  }

  private buildCheckpoints(count: number): TrackCheckpoint[] {
    const result: TrackCheckpoint[] = [];
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const position = this.curve.getPointAt(t);
      position.y += this.elevationOffset;
      const tangent = this.curve.getTangentAt(t).normalize();
      const right = new THREE.Vector3().crossVectors(tangent, WORLD_UP).normalize();
      const normal = new THREE.Vector3().crossVectors(right, tangent).normalize();

      result.push({
        index: i,
        t,
        position,
        tangent,
        right,
        normal,
        width: this.definition.roadWidth,
      });
    }
    return result;
  }
}
