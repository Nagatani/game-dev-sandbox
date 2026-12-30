import * as THREE from 'three';
import { TrackData } from './TrackData';
import { VehiclePhysics } from '../vehicle/VehiclePhysics';

export interface LapState {
  lap: number;
  passedCheckpoints: number;
  totalCheckpoints: number;
  currentLapTime: number;
  totalRaceTime: number;
  lapTimes: number[];
  lastLapTime: number | null;
  bestLapTime: number | null;
  /** Continuous progress score: (lap - 1) + trackProgress, used for live rankings & rubber-banding */
  raceProgress: number;
  isWrongWay: boolean;
  justCompletedLap: boolean;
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
  private totalRaceTime = 0;
  private lapTimes: number[] = [];
  private lastLapTime: number | null = null;
  private bestLapTime: number | null = null;
  private currentProgress = 0;

  private prevProgress = 0;
  private initialized = false;
  private wrongWayTimer = 0;
  private isWrongWay = false;
  private justCompletedLap = false;

  private readonly forwardVec = new THREE.Vector3();

  constructor(track: TrackData) {
    this.track = track;
  }

  public reset(initialProgress = 0): void {
    this.lap = 1;
    this.nextCheckpointIndex = 1;
    this.currentLapTime = 0;
    this.totalRaceTime = 0;
    this.lapTimes = [];
    this.lastLapTime = null;
    this.bestLapTime = null;
    this.currentProgress = initialProgress;
    this.prevProgress = initialProgress;
    this.initialized = true;
    this.wrongWayTimer = 0;
    this.isWrongWay = false;
    this.justCompletedLap = false;
  }

  public update(vehicle: VehiclePhysics, dt: number, countTime = true): LapState {
    const query = vehicle.lastQuery;
    const totalCheckpoints = this.track.checkpoints.length;
    this.justCompletedLap = false;

    if (countTime) {
      this.currentLapTime += dt;
      this.totalRaceTime += dt;
    }

    if (query) {
      const curr = query.progress;
      this.currentProgress = curr;

      if (!this.initialized) {
        this.prevProgress = curr;
        this.initialized = true;
      } else {
        let delta = curr - this.prevProgress;
        if (delta > 0.5) delta -= 1;
        if (delta < -0.5) delta += 1;

        if (delta > 0 && delta < 0.2) {
          if (this.nextCheckpointIndex < totalCheckpoints) {
            const targetT = this.track.checkpoints[this.nextCheckpointIndex].t;
            if (this.crossedForward(this.prevProgress, curr, targetT)) {
              this.nextCheckpointIndex++;
            }
          } else if (this.prevProgress > 0.8 && curr < 0.2) {
            this.lastLapTime = this.currentLapTime;
            this.lapTimes.push(this.lastLapTime);
            if (this.bestLapTime === null || this.lastLapTime < this.bestLapTime) {
              this.bestLapTime = this.lastLapTime;
            }
            this.lap++;
            this.currentLapTime = 0;
            this.nextCheckpointIndex = 1;
            this.justCompletedLap = true;
          }
        }

        this.prevProgress = curr;
      }

      // Wrong-way detection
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
    // Handle grid positions slightly behind start line (t > 0.9 on Lap 1 before CP 1)
    const normalizedProgress =
      this.lap === 1 && this.nextCheckpointIndex === 1 && this.currentProgress > 0.8
        ? this.currentProgress - 1
        : this.currentProgress;

    return {
      lap: this.lap,
      passedCheckpoints: Math.max(0, this.nextCheckpointIndex - 1),
      totalCheckpoints,
      currentLapTime: this.currentLapTime,
      totalRaceTime: this.totalRaceTime,
      lapTimes: this.lapTimes,
      lastLapTime: this.lastLapTime,
      bestLapTime: this.bestLapTime,
      raceProgress: this.lap - 1 + normalizedProgress,
      isWrongWay: this.isWrongWay,
      justCompletedLap: this.justCompletedLap,
    };
  }

  private crossedForward(prev: number, curr: number, target: number): boolean {
    if (prev <= curr) {
      return prev < target && curr >= target;
    }
    return prev < target || curr >= target;
  }
}
