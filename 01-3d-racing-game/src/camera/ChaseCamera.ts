import * as THREE from 'three';
import { GAME_CONFIG } from '../config';
import { TrackData } from '../track/TrackData';
import { TrackQuery } from '../track/TrackQuery';
import { VehiclePhysics } from '../vehicle/VehiclePhysics';

/**
 * Arcade chase camera with smooth follow lag, speed-reactive FOV,
 * and lateral framing shift when cornering or drifting.
 */
export class ChaseCamera {
  public readonly camera: THREE.PerspectiveCamera;

  private readonly currentPosition = new THREE.Vector3();
  private readonly currentLookAt = new THREE.Vector3();
  private readonly forwardVec = new THREE.Vector3();
  private readonly rightVec = new THREE.Vector3();
  private readonly desiredPosition = new THREE.Vector3();
  private readonly desiredLookAt = new THREE.Vector3();

  private currentLateralShift = 0;

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(
      GAME_CONFIG.camera.baseFov,
      aspect,
      0.1,
      650
    );
  }

  public resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  public snapTo(vehicle: VehiclePhysics): void {
    const cfg = GAME_CONFIG.camera;
    vehicle.getForwardVector(this.forwardVec);

    this.currentLateralShift = 0;
    this.currentPosition
      .copy(vehicle.position)
      .addScaledVector(this.forwardVec, -cfg.distance);
    this.currentPosition.y = vehicle.position.y + cfg.height;

    this.currentLookAt
      .copy(vehicle.position)
      .addScaledVector(this.forwardVec, cfg.lookAheadDistance);
    this.currentLookAt.y = vehicle.position.y + cfg.lookAtHeight;

    this.camera.fov = cfg.baseFov;
    this.camera.updateProjectionMatrix();
    this.camera.position.copy(this.currentPosition);
    this.camera.lookAt(this.currentLookAt);
  }

  public update(vehicle: VehiclePhysics, dt: number, trackQuery?: TrackQuery): void {
    const cfg = GAME_CONFIG.camera;
    const speedRatio = THREE.MathUtils.clamp(
      Math.abs(vehicle.forwardSpeed) / GAME_CONFIG.vehicle.maxForwardSpeed,
      0,
      1
    );

    vehicle.getForwardVector(this.forwardVec);
    vehicle.getRightVector(this.rightVec);

    // Shift camera slightly toward the outside of the turn so the apex & exit stay clear
    const driftMult = vehicle.isDrifting ? cfg.driftLateralMultiplier : 1.0;
    const targetLateralShift =
      -vehicle.steerInput * cfg.cornerLateralOffset * driftMult * (0.35 + 0.65 * speedRatio);

    this.currentLateralShift = THREE.MathUtils.lerp(
      this.currentLateralShift,
      targetLateralShift,
      1 - Math.exp(-cfg.lateralSmoothness * dt)
    );

    // Slight pullback at high speed & mini-turbo boost for extra speed sensation
    const boostDistance = vehicle.isBoosting ? 0.9 : 0;
    const dynamicDistance = cfg.distance + speedRatio * 1.1 + boostDistance;

    this.desiredPosition
      .copy(vehicle.position)
      .addScaledVector(this.forwardVec, -dynamicDistance)
      .addScaledVector(this.rightVec, this.currentLateralShift);
    this.desiredPosition.y = vehicle.position.y + cfg.height + speedRatio * 0.25;

    this.desiredLookAt
      .copy(vehicle.position)
      .addScaledVector(this.forwardVec, cfg.lookAheadDistance)
      .addScaledVector(this.rightVec, -this.currentLateralShift * 0.45);
    this.desiredLookAt.y = vehicle.position.y + cfg.lookAtHeight;

    this.currentPosition.lerp(
      this.desiredPosition,
      1 - Math.exp(-cfg.positionSmoothness * dt)
    );
    this.currentLookAt.lerp(
      this.desiredLookAt,
      1 - Math.exp(-cfg.lookAtSmoothness * dt)
    );

    // Prevent camera from clipping into sloped road surfaces or terrain
    let minAllowedY = 1.4;
    if (trackQuery) {
      const camQuery = trackQuery.query(
        this.currentPosition,
        0,
        vehicle.lastQuery?.sampleIndex
      );
      if (Math.abs(camQuery.lateralOffset) <= 28) {
        minAllowedY = Math.max(minAllowedY, camQuery.groundY + 1.8);
      }
    }
    if (this.currentPosition.y < minAllowedY) {
      this.currentPosition.y = minAllowedY;
    }

    // Speed-linked & boost-reactive FOV
    const boostFov = vehicle.isBoosting ? cfg.boostFovBonus : 0;
    const targetFov =
      THREE.MathUtils.lerp(cfg.baseFov, cfg.maxFov, speedRatio * speedRatio) + boostFov;
    const nextFov = THREE.MathUtils.lerp(
      this.camera.fov,
      targetFov,
      1 - Math.exp(-cfg.fovSmoothness * dt)
    );
    if (Math.abs(nextFov - this.camera.fov) > 0.01) {
      this.camera.fov = nextFov;
      this.camera.updateProjectionMatrix();
    }

    this.camera.position.copy(this.currentPosition);
    this.camera.lookAt(this.currentLookAt);
  }

  /**
   * Scenic slow orbiting camera for the title screen overlooking the coastal circuit.
   */
  public updateTitleOrbit(track: TrackData, elapsedSeconds: number): void {
    const cfg = GAME_CONFIG.camera;
    const count = track.samples.length;
    const idx = Math.floor(((elapsedSeconds * cfg.titleOrbitSpeed) % 1) * count);
    const lookIdx = (idx + Math.floor(count * 0.08)) % count;

    const focus = track.samples[idx].position;
    const ahead = track.samples[lookIdx].position;
    const angle = elapsedSeconds * 0.18;

    this.camera.position.set(
      focus.x + Math.cos(angle) * cfg.titleOrbitDistance,
      Math.max(focus.y + cfg.titleOrbitHeight, 12),
      focus.z + Math.sin(angle) * cfg.titleOrbitDistance
    );
    this.camera.lookAt(ahead.x, ahead.y + 2, ahead.z);

    if (Math.abs(this.camera.fov - cfg.baseFov) > 0.05) {
      this.camera.fov = cfg.baseFov;
      this.camera.updateProjectionMatrix();
    }
  }
}
