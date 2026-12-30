import * as THREE from 'three';
import { GAME_CONFIG } from '../config';
import { ControlInput } from '../core/Input';
import { TrackData } from '../track/TrackData';
import { TrackQuery, TrackQueryResult } from '../track/TrackQuery';

export class VehiclePhysics {
  public readonly position = new THREE.Vector3();
  public readonly velocity = new THREE.Vector3();
  public heading = 0;
  public angularVelocity = 0;

  public forwardSpeed = 0;
  public lateralSpeed = 0;
  public longitudinalAccel = 0;
  public steerInput = 0;
  public isDrifting = false;
  public isBraking = false;
  public isOffRoad = false;
  public lastQuery: TrackQueryResult | null = null;

  private readonly track: TrackData;
  private readonly trackQuery: TrackQuery;
  private readonly forwardVec = new THREE.Vector3();
  private readonly rightVec = new THREE.Vector3();

  constructor(track: TrackData, trackQuery: TrackQuery) {
    this.track = track;
    this.trackQuery = trackQuery;
    this.resetToStart();
  }

  public resetToStart(): void {
    const spawn = this.track.getSpawnTransform(0, 0);
    this.placeAt(spawn.position, spawn.heading);
  }

  public respawnOnTrack(): void {
    const progress = this.lastQuery ? this.lastQuery.progress : 0;
    const spawn = this.track.getSpawnTransform(0, progress);
    this.placeAt(spawn.position, spawn.heading);
  }

  public placeAt(position: THREE.Vector3, heading: number): void {
    this.position.copy(position);
    this.position.y = 0;
    this.heading = heading;
    this.velocity.set(0, 0, 0);
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.angularVelocity = 0;
    this.longitudinalAccel = 0;
    this.isDrifting = false;
    this.isBraking = false;
    this.isOffRoad = false;
    this.lastQuery = this.trackQuery.query(
      this.position,
      GAME_CONFIG.vehicle.collisionRadius
    );
  }

  public getForwardVector(target = new THREE.Vector3()): THREE.Vector3 {
    return target.set(-Math.sin(this.heading), 0, -Math.cos(this.heading));
  }

  public getRightVector(target = new THREE.Vector3()): THREE.Vector3 {
    return target.set(Math.cos(this.heading), 0, -Math.sin(this.heading));
  }

  public step(input: ControlInput, dt: number): void {
    const cfg = GAME_CONFIG.vehicle;

    if (input.reset) {
      this.respawnOnTrack();
      return;
    }

    this.steerInput = input.steer;

    // 1. Decompose world velocity into current local forward/right basis
    this.getForwardVector(this.forwardVec);
    this.getRightVector(this.rightVec);

    let forwardSpeed = this.velocity.dot(this.forwardVec);
    let lateralSpeed = this.velocity.dot(this.rightVec);
    const prevForwardSpeed = forwardSpeed;

    // 2. Longitudinal acceleration, braking, coast drag, air drag, off-road drag
    const maxSpeed = this.isOffRoad
      ? cfg.maxForwardSpeed * cfg.offRoadMaxSpeedRatio
      : cfg.maxForwardSpeed;

    this.isBraking = input.brake > 0.05 && forwardSpeed > 1.0;

    if (input.throttle > 0) {
      forwardSpeed += cfg.acceleration * input.throttle * dt;
    }
    if (input.brake > 0) {
      if (forwardSpeed > 0.5) {
        forwardSpeed -= cfg.braking * input.brake * dt;
        if (forwardSpeed < 0) forwardSpeed = 0;
      } else {
        forwardSpeed -= cfg.acceleration * 0.65 * input.brake * dt;
      }
    }

    // Coasting resistance when neither accelerating nor reversing
    if (input.throttle === 0 && input.brake === 0) {
      const dragStep = cfg.coastDrag * dt;
      if (Math.abs(forwardSpeed) <= dragStep) {
        forwardSpeed = 0;
      } else {
        forwardSpeed -= Math.sign(forwardSpeed) * dragStep;
      }
    }

    // Quadratic aerodynamic drag & off-road rolling resistance
    const offRoadFactor = this.isOffRoad ? cfg.offRoadDragMultiplier : 1.0;
    const airDrag = cfg.airDragFactor * forwardSpeed * Math.abs(forwardSpeed) * offRoadFactor;
    forwardSpeed -= airDrag * dt;

    if (this.isOffRoad && forwardSpeed > maxSpeed) {
      forwardSpeed = THREE.MathUtils.lerp(forwardSpeed, maxSpeed, 1 - Math.exp(-3.5 * dt));
    }
    forwardSpeed = THREE.MathUtils.clamp(
      forwardSpeed,
      -cfg.maxReverseSpeed,
      cfg.maxForwardSpeed
    );

    // 3. Arcade drift state
    const absForward = Math.abs(forwardSpeed);
    const wantsDrift =
      input.drift &&
      forwardSpeed >= cfg.driftEntryMinSpeed &&
      (Math.abs(input.steer) > 0.05 || Math.abs(lateralSpeed) > 2.5);
    this.isDrifting = wantsDrift;

    if (this.isDrifting) {
      forwardSpeed *= cfg.driftSpeedRetention;
    }

    // 4. Steering & yaw angular velocity with damping
    const speedRatio = THREE.MathUtils.clamp(absForward / cfg.maxForwardSpeed, 0, 1);
    const lowSpeedSteerRamp = THREE.MathUtils.clamp(absForward / 5.0, 0, 1);
    const highSpeedScale = THREE.MathUtils.lerp(1.0, cfg.highSpeedSteerFactor, speedRatio);
    const reverseSign = forwardSpeed >= -0.1 ? 1 : -1;

    const driftBoost = this.isDrifting ? cfg.driftSteerBoost : 1.0;
    const targetAngularVel =
      input.steer * cfg.steerRate * lowSpeedSteerRamp * highSpeedScale * driftBoost * reverseSign;

    const yawDamping = this.isDrifting ? cfg.driftAngularDamping : cfg.angularDamping;
    this.angularVelocity = THREE.MathUtils.lerp(
      this.angularVelocity,
      targetAngularVel,
      1 - Math.exp(-yawDamping * dt)
    );

    this.heading += this.angularVelocity * dt;

    // 5. Recompose world velocity before updating basis, then project onto new basis
    //    so turning naturally induces lateral slip (tail slide during drift)
    this.velocity
      .copy(this.forwardVec)
      .multiplyScalar(forwardSpeed)
      .addScaledVector(this.rightVec, lateralSpeed);

    this.getForwardVector(this.forwardVec);
    this.getRightVector(this.rightVec);

    forwardSpeed = this.velocity.dot(this.forwardVec);
    lateralSpeed = this.velocity.dot(this.rightVec);

    // 6. Apply lateral grip / drift friction
    const lateralFriction = this.isDrifting
      ? cfg.driftLateralFriction
      : cfg.gripLateralFriction;
    lateralSpeed *= Math.exp(-lateralFriction * dt);

    // Subtle arcade counter-steer stability so drifting feels controllable
    if (this.isDrifting && Math.abs(lateralSpeed) > 0.5) {
      const counterAssist = Math.sign(lateralSpeed) * input.steer < 0 ? cfg.driftCounterSteerAssist : 0;
      lateralSpeed *= Math.exp(-counterAssist * dt);
    }

    // Reconstruct final world velocity
    this.velocity
      .copy(this.forwardVec)
      .multiplyScalar(forwardSpeed)
      .addScaledVector(this.rightVec, lateralSpeed);

    // 7. Integrate position
    this.position.addScaledVector(this.velocity, dt);
    this.position.y = 0;

    // 8. Query track surface & resolve guardrail collision
    const query = this.trackQuery.query(
      this.position,
      cfg.collisionRadius,
      this.lastQuery?.sampleIndex
    );
    this.lastQuery = query;
    this.isOffRoad = query.isOffRoad;

    if (query.wallPenetration > 0) {
      // Push vehicle back inside the guardrail boundary
      this.position.addScaledVector(query.wallNormal, query.wallPenetration);

      // Reflect inward velocity component and scrub some speed
      const vn = this.velocity.dot(query.wallNormal);
      if (vn < 0) {
        this.velocity.addScaledVector(query.wallNormal, -(1 + cfg.wallBounce) * vn);
        this.velocity.multiplyScalar(cfg.wallSpeedRetention);
        this.angularVelocity *= 0.4;
      }

      // Recompute local components after wall impact
      forwardSpeed = this.velocity.dot(this.forwardVec);
      lateralSpeed = this.velocity.dot(this.rightVec);
    }

    this.forwardSpeed = forwardSpeed;
    this.lateralSpeed = lateralSpeed;
    this.longitudinalAccel = (forwardSpeed - prevForwardSpeed) / dt;
  }
}
