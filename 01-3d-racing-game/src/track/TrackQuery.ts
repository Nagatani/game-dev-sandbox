import * as THREE from 'three';
import { TrackData } from './TrackData';

export interface TrackQueryResult {
  sampleIndex: number;
  /** Normalized progress along the closed track in [0, 1) */
  progress: number;
  closestPoint: THREE.Vector3;
  /** 3D road elevation at closest point */
  groundY: number;
  /** 3D road tangent (includes slope) */
  tangent: THREE.Vector3;
  /** Horizontal right vector perpendicular to tangent */
  right: THREE.Vector3;
  /** 3D road surface normal */
  surfaceNormal: THREE.Vector3;
  /** Signed distance from track centerline (+right, -left) */
  lateralOffset: number;
  isOnRoad: boolean;
  isOnCurb: boolean;
  isOffRoad: boolean;
  /** > 0 when vehicle collides with or penetrates the guardrail */
  wallPenetration: number;
  /** Horizontal unit normal pointing from the wall back toward the track center */
  wallNormal: THREE.Vector3;
}

const LOCAL_SEARCH_WINDOW = 22;

/**
 * Spatial query helper for TrackData.
 * Computes closest point, 3D elevation & surface normal, progress t, and guardrail collisions.
 */
export class TrackQuery {
  private readonly track: TrackData;

  constructor(track: TrackData) {
    this.track = track;
  }

  public query(
    position: THREE.Vector3,
    collisionRadius: number,
    hintIndex?: number
  ): TrackQueryResult {
    const samples = this.track.samples;
    const count = samples.length;

    let bestIndex = 0;
    let bestDistSq = Infinity;

    if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < count) {
      for (let offset = -LOCAL_SEARCH_WINDOW; offset <= LOCAL_SEARCH_WINDOW; offset++) {
        const idx = (hintIndex + offset + count) % count;
        const p = samples[idx].position;
        const dx = position.x - p.x;
        const dz = position.z - p.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIndex = idx;
        }
      }
    }

    const fallbackThresholdSq = (this.track.wallOffset + 18) ** 2;
    if (hintIndex === undefined || bestDistSq > fallbackThresholdSq) {
      bestDistSq = Infinity;
      for (let i = 0; i < count; i++) {
        const p = samples[i].position;
        const dx = position.x - p.x;
        const dz = position.z - p.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIndex = i;
        }
      }
    }

    const s0 = samples[bestIndex];
    const sNext = samples[(bestIndex + 1) % count];
    const sPrev = samples[(bestIndex - 1 + count) % count];

    const segNextX = sNext.position.x - s0.position.x;
    const segNextZ = sNext.position.z - s0.position.z;
    const relX = position.x - s0.position.x;
    const relZ = position.z - s0.position.z;

    let segStart = s0;
    let segEnd = sNext;
    let segFrac = 0;

    if (relX * segNextX + relZ * segNextZ >= 0) {
      const lenSq = segNextX * segNextX + segNextZ * segNextZ;
      segFrac =
        lenSq > 1e-6
          ? THREE.MathUtils.clamp((relX * segNextX + relZ * segNextZ) / lenSq, 0, 1)
          : 0;
    } else {
      segStart = sPrev;
      segEnd = s0;
      const sx = segEnd.position.x - segStart.position.x;
      const sz = segEnd.position.z - segStart.position.z;
      const rx = position.x - segStart.position.x;
      const rz = position.z - segStart.position.z;
      const lenSq = sx * sx + sz * sz;
      segFrac =
        lenSq > 1e-6 ? THREE.MathUtils.clamp((rx * sx + rz * sz) / lenSq, 0, 1) : 1;
    }

    const closestPoint = new THREE.Vector3().lerpVectors(
      segStart.position,
      segEnd.position,
      segFrac
    );
    const tangent = new THREE.Vector3()
      .lerpVectors(segStart.tangent, segEnd.tangent, segFrac)
      .normalize();
    const right = new THREE.Vector3()
      .lerpVectors(segStart.right, segEnd.right, segFrac)
      .normalize();
    const surfaceNormal = new THREE.Vector3()
      .lerpVectors(segStart.normal, segEnd.normal, segFrac)
      .normalize();

    let progress = segStart.t + (1 / count) * segFrac;
    if (progress >= 1) progress -= 1;

    const lateralOffset =
      (position.x - closestPoint.x) * right.x +
      (position.z - closestPoint.z) * right.z;
    const absLat = Math.abs(lateralOffset);

    const isOnRoad = absLat <= this.track.halfRoadWidth;
    const isOnCurb = !isOnRoad && absLat <= this.track.curbOuterOffset;
    const isOffRoad = absLat > this.track.curbOuterOffset;

    const maxAllowedOffset = this.track.wallOffset - collisionRadius;
    const wallPenetration = Math.max(0, absLat - maxAllowedOffset);
    const wallNormal = new THREE.Vector3();
    if (wallPenetration > 0) {
      const sign = lateralOffset >= 0 ? -1 : 1;
      wallNormal.copy(right).multiplyScalar(sign);
    }

    return {
      sampleIndex: bestIndex,
      progress,
      closestPoint,
      groundY: closestPoint.y,
      tangent,
      right,
      surfaceNormal,
      lateralOffset,
      isOnRoad,
      isOnCurb,
      isOffRoad,
      wallPenetration,
      wallNormal,
    };
  }
}
