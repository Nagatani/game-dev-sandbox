import * as THREE from 'three';
import { DAYTIME_CIRCUIT_THEME, GAME_CONFIG, TrackTheme } from '../config';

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
}

export interface TrackSample {
  index: number;
  t: number;
  distance: number;
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
}

export interface TrackCheckpoint {
  index: number;
  t: number;
  position: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  width: number;
}

/**
 * Default arcade circuit with a fast home straight, sweeping S-curves,
 * a wide hairpin for long drifts, and a technical back chicane.
 */
export const DEFAULT_CIRCUIT_TRACK: TrackDefinition = {
  id: 'sunshine-circuit',
  name: 'Sunshine Circuit',
  theme: DAYTIME_CIRCUIT_THEME,
  roadWidth: GAME_CONFIG.track.roadWidth,
  curbWidth: GAME_CONFIG.track.curbWidth,
  shoulderWidth: GAME_CONFIG.track.shoulderWidth,
  samples: GAME_CONFIG.track.samples,
  checkpointCount: GAME_CONFIG.track.checkpointCount,
  controlPoints: [
    [0, 0, 60],
    [0, 0, -55],
    [22, 0, -125],
    [95, 0, -145],
    [165, 0, -105],
    [175, 0, -35],
    [118, 0, -5],
    [115, 0, 52],
    [168, 0, 95],
    [140, 0, 152],
    [60, 0, 150],
    [12, 0, 118],
  ],
};

const UP = new THREE.Vector3(0, 1, 0);

export class TrackData {
  public readonly definition: TrackDefinition;
  public readonly curve: THREE.CatmullRomCurve3;
  public readonly samples: TrackSample[];
  public readonly checkpoints: TrackCheckpoint[];
  public readonly totalLength: number;

  public readonly halfRoadWidth: number;
  public readonly curbOuterOffset: number;
  public readonly wallOffset: number;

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

    this.samples = this.buildSamples(definition.samples);
    this.checkpoints = this.buildCheckpoints(definition.checkpointCount);
  }

  public getSpawnTransform(lateralOffset = 0, progressOffset = 0): {
    position: THREE.Vector3;
    heading: number;
  } {
    const t = ((progressOffset % 1) + 1) % 1;
    const position = this.curve.getPointAt(t);
    const tangent = this.curve.getTangentAt(t).setY(0).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, UP).normalize();

    position.addScaledVector(right, lateralOffset);
    const heading = Math.atan2(-tangent.x, -tangent.z);

    return { position, heading };
  }

  private buildSamples(count: number): TrackSample[] {
    const result: TrackSample[] = [];
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const position = this.curve.getPointAt(t);
      const tangent = this.curve.getTangentAt(t).setY(0).normalize();
      const right = new THREE.Vector3().crossVectors(tangent, UP).normalize();

      result.push({
        index: i,
        t,
        distance: t * this.totalLength,
        position,
        tangent,
        right,
      });
    }
    return result;
  }

  private buildCheckpoints(count: number): TrackCheckpoint[] {
    const result: TrackCheckpoint[] = [];
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const position = this.curve.getPointAt(t);
      const tangent = this.curve.getTangentAt(t).setY(0).normalize();
      const right = new THREE.Vector3().crossVectors(tangent, UP).normalize();

      result.push({
        index: i,
        t,
        position,
        tangent,
        right,
        width: this.definition.roadWidth,
      });
    }
    return result;
  }
}
