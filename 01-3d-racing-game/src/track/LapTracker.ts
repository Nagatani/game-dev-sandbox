import * as THREE from 'three';
import { TrackData } from './TrackData';
import { VehiclePhysics } from '../vehicle/VehiclePhysics';

export interface LapState {
  lap: number;
  passedCheckpoints: number;
  totalCheckpoints: number;
  currentLapTime: number;
  lastLapTime: number | null;
  bestLapTime: number | null;
  isWrongWay: boolean;
}

/**
 * Sequential checkpoint-based lap tracker.
 * - Prevents shortcuts by requiring every checkpoint 1..N-1 in order before finish line counts.
 * - Detects sustained wrong-way driving using heading/velocity vs track tangent alignment.
 */
export class LapTracker {
  private readonly track: TrackData;
  private lap = 1;
  private nextCheckpointIndex = 1;
  private currentLapTime = 0;
  private lastLapTime: number | null = null;
  private bestLapTime: number | null = null;

  private prevProgress = 0;
  private initialized = false;
  private wrongWayTimer = 0;
  private isWrongWay = false;

  private readonly forwardVec = new THREE.Vector3();

  constructor(track: TrackData) {
    this.track = track;
  }

  public reset(): void {
    this.lap = 1;
    this.nextCheckpointIndex = 1;
    this.currentLapTime = 0;
    this.lastLapTime = null;
    this.bestLapTime = null;
    this.prevProgress = 0;
    this.initialized = false;
    this.wrongWayTimer = 0;
    this.isWrongWay = false;
  }

  public update(vehicle: VehiclePhysics, dt: number): LapState {
    const query = vehicle.lastQuery;
    const totalCheckpoints = this.track.checkpoints.length;

    this.currentLapTime += dt;

    if (query) {
      const curr = query.progress;

      if (!this.initialized) {
        this.prevProgress = curr;
        this.initialized = true;
      } else {
        // Compute shortest signed delta along the circular [0, 1) track
        let delta = curr - this.prevProgress;
        if (delta > 0.5) delta -= 1;
        if (delta < -0.5) delta += 1;

        // Only advance checkpoints when moving forward without huge teleports
        if (delta > 0 && delta < 0.2) {
          if (this.nextCheckpointIndex < totalCheckpoints) {
            const targetT = this.track.checkpoints[this.nextCheckpointIndex].t;
            if (this.crossedForward(this.prevProgress, curr, targetT)) {
              this.nextCheckpointIndex++;
            }
          } else {
            // All intermediate checkpoints passed; wait for finish line wrap-around (t = 0)
            if (this.prevProgress > 0.8 && curr < 0.2) {
              this.lastLapTime = this.currentLapTime;
              if (this.bestLapTime === null || this.lastLapTime < this.bestLapTime) {
                this.bestLapTime = this.lastLapTime;
              }
              this.lap++;
              this.currentLapTime = 0;
              this.nextCheckpointIndex = 1;
            }
          }
        }

        this.prevProgress = curr;
      }

      // Wrong-way detection: compare car heading & velocity against horizontal track tangent
      vehicle.getForwardVector(this.forwardVec);
      const tx = query.tangent.x;
      const tz = query.tangent.z;
      const tLen = Math.hypot(tx, tz) || 1;
      const headingDot = (this.forwardVec.x * tx + this.forwardVec.z * tz) / tLen;
      const velDot = (vehicle.velocity.x * tx + vehicle.velocity.z * tz) / tLen;

      const movingBackward = velDot < -3.0;
      const facingWrongWay = headingDot < -0.45 && Math.abs(vehicle.forwardSpeed) > 2.0;

      if (movingBackward || facingWrongWay) {
        this.wrongWayTimer += dt;
        if (this.wrongWayTimer >= 0.45) {
          this.isWrongWay = true;
        }
      } else {
        this.wrongWayTimer = Math.max(0, this.wrongWayTimer - dt * 2.5);
        if (this.wrongWayTimer === 0) {
          this.isWrongWay = false;
        }
      }
    }

    return this.getState();
  }

  public getState(): LapState {
    const totalCheckpoints = this.track.checkpoints.length;
    return {
      lap: this.lap,
      passedCheckpoints: Math.max(0, this.nextCheckpointIndex - 1),
      totalCheckpoints,
      currentLapTime: this.currentLapTime,
      lastLapTime: this.lastLapTime,
      bestLapTime: this.bestLapTime,
      isWrongWay: this.isWrongWay,
    };
  }

  private crossedForward(prev: number, curr: number, target: number): boolean {
    if (prev <= curr) {
      return prev < target && curr >= target;
    }
    // Wrap-around case
    return prev < target || curr >= target;
  }
}
