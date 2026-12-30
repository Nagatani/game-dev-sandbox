import * as THREE from 'three';
import { GAME_CONFIG } from '../config';
import { ControlInput } from '../core/Input';
import { TrackData } from '../track/TrackData';
import { VehiclePhysics } from './VehiclePhysics';

export interface AIProfile {
  name: string;
  skill: number;
  laneOffset: number;
  phase: number;
}

/**
 * Spline-following arcade AI controller:
 * - Tracks a look-ahead point + per-car lateral lane offset
 * - Measures upcoming corner curvature to brake/modulate throttle before tight turns
 * - Applies gentle configurable rubber-banding relative to the player
 */
export class AIController {
  private readonly track: TrackData;
  private readonly profile: AIProfile;

  private readonly targetPoint = new THREE.Vector3();
  private readonly toTarget = new THREE.Vector3();
  private readonly forwardVec = new THREE.Vector3();
  private readonly rightVec = new THREE.Vector3();

  constructor(track: TrackData, profile: AIProfile) {
    this.track = track;
    this.profile = profile;
  }

  public computeInput(
    vehicle: VehiclePhysics,
    aiRaceProgress: number,
    playerRaceProgress: number,
    elapsedSeconds: number
  ): ControlInput {
    const cfg = GAME_CONFIG.ai;
    const query = vehicle.lastQuery;
    if (!query) {
      return { throttle: 1, brake: 0, steer: 0, drift: false, reset: false };
    }

    const sampleCount = this.track.samples.length;
    const lookAheadSteps = Math.max(
      1,
      Math.round((cfg.lookAheadDistance / this.track.totalLength) * sampleCount)
    );
    const curveSteps = Math.max(
      2,
      Math.round((cfg.curvatureLookAheadDistance / this.track.totalLength) * sampleCount)
    );

    const targetSample =
      this.track.samples[(query.sampleIndex + lookAheadSteps) % sampleCount];
    const farSample =
      this.track.samples[(query.sampleIndex + curveSteps) % sampleCount];

    // Gentle lane weaving clamped safely within the road width
    const weave =
      Math.sin(elapsedSeconds * cfg.laneWeaveFrequency + this.profile.phase) *
      cfg.laneWeaveAmplitude;
    const maxLane = this.track.halfRoadWidth - 2.2;
    const desiredLane = THREE.MathUtils.clamp(
      this.profile.laneOffset + weave,
      -maxLane,
      maxLane
    );

    this.targetPoint
      .copy(targetSample.position)
      .addScaledVector(targetSample.right, desiredLane);

    // Steering angle error in vehicle horizontal frame (+1 = left, -1 = right)
    vehicle.getForwardVector(this.forwardVec);
    vehicle.getRightVector(this.rightVec);

    this.toTarget.subVectors(this.targetPoint, vehicle.position);
    this.toTarget.y = 0;

    const localForward = this.toTarget.dot(this.forwardVec);
    const localRight = this.toTarget.dot(this.rightVec);
    // localRight > 0 means target is to the right -> steer should be negative
    const angleError = Math.atan2(localRight, Math.max(localForward, 0.5));
    const steer = THREE.MathUtils.clamp(-angleError * cfg.steerGain, -1, 1);

    // Upcoming corner curvature estimation from tangent change
    const dotTangent = THREE.MathUtils.clamp(
      query.tangent.x * farSample.tangent.x + query.tangent.z * farSample.tangent.z,
      -1,
      1
    );
    const turnAngle = Math.acos(dotTangent); // radians
    const cornerSpeedRatio = THREE.MathUtils.clamp(
      1 - turnAngle * cfg.cornerSlowdownSensitivity,
      cfg.minCornerSpeedRatio,
      1.0
    );

    // Gentle rubber-banding so rivals stay competitive without feeling unfair
    let rubberBandMult = 1.0;
    if (cfg.rubberBand.enabled) {
      const progressDiff = aiRaceProgress - playerRaceProgress;
      const norm = THREE.MathUtils.clamp(progressDiff / cfg.rubberBand.maxDelta, -1, 1);
      if (norm > 0) {
        rubberBandMult = 1 - norm * cfg.rubberBand.maxSlowDownPenalty;
      } else {
        rubberBandMult = 1 - norm * cfg.rubberBand.maxCatchUpBoost;
      }
    }

    const desiredSpeed =
      GAME_CONFIG.vehicle.maxForwardSpeed *
      this.profile.skill *
      cornerSpeedRatio *
      rubberBandMult;

    let throttle = 0;
    let brake = 0;
    if (vehicle.forwardSpeed < desiredSpeed - 1.5) {
      throttle = 1;
    } else if (vehicle.forwardSpeed > desiredSpeed + 4.5) {
      brake = THREE.MathUtils.clamp((vehicle.forwardSpeed - desiredSpeed) / 14, 0.15, 0.85);
    } else {
      throttle = 0.55;
    }

    return {
      throttle,
      brake,
      steer,
      drift: false,
      reset: false,
    };
  }
}
