import * as THREE from 'three';
import { GAME_CONFIG } from '../config';
import { ControlInput } from '../core/Input';
import { TrackData } from '../track/TrackData';
import { TrackQuery, TrackQueryResult } from '../track/TrackQuery';

export class VehiclePhysics {
  public readonly position = new THREE.Vector3();
  public readonly velocity = new THREE.Vector3();
  public readonly surfaceNormal = new THREE.Vector3(0, 1, 0);
  public heading = 0;
  public angularVelocity = 0;

  public forwardSpeed = 0;
  public lateralSpeed = 0;
  public longitudinalAccel = 0;
  public steerInput = 0;
  public isDrifting = false;
  public driftChargeTime = 0;
  public isDriftCharged = false;
  public boostTimer = 0;
  public isBoosting = false;
  public isBraking = false;
  public isOffRoad = false;
  /** Impulse magnitude from the latest wall impact in this fixed step (0 if no impact) */
  public lastWallImpact = 0;
  public lastQuery: TrackQueryResult | null = null;

  private readonly track: TrackData;
  private readonly trackQuery: TrackQuery;
  private readonly forwardVec = new THREE.Vector3();
  private readonly rightVec = new THREE.Vector3();
  private readonly wallTangentVel = new THREE.Vector3();

  constructor(track: TrackData, trackQuery: TrackQuery) {
    this.track = track;
    this.trackQuery = trackQuery;
    this.resetToStart();
  }

  public resetToStart(): void {
    const spawn = this.track.getSpawnTransform(0, 0);
    this.placeAt(spawn.position, spawn.heading, spawn.normal);
  }

  public respawnOnTrack(): void {
    const progress = this.lastQuery ? this.lastQuery.progress : 0;
    const spawn = this.track.getSpawnTransform(0, progress);
    this.placeAt(spawn.position, spawn.heading, spawn.normal);
  }

  public placeAt(
    position: THREE.Vector3,
    heading: number,
    normal = new THREE.Vector3(0, 1, 0)
  ): void {
    this.position.copy(position);
    this.heading = heading;
    this.surfaceNormal.copy(normal).normalize();
    this.velocity.set(0, 0, 0);
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.angularVelocity = 0;
    this.longitudinalAccel = 0;
    this.isDrifting = false;
    this.driftChargeTime = 0;
    this.isDriftCharged = false;
    this.boostTimer = 0;
    this.isBoosting = false;
    this.isBraking = false;
    this.isOffRoad = false;
    this.lastWallImpact = 0;
    this.lastQuery = this.trackQuery.query(
      this.position,
      GAME_CONFIG.vehicle.collisionRadius
    );
    this.position.y = this.lastQuery.groundY;
    this.surfaceNormal.copy(this.lastQuery.surfaceNormal);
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
    this.lastWallImpact = 0;

    // 1. Decompose horizontal world velocity into current local forward/right basis
    this.getForwardVector(this.forwardVec);
    this.getRightVector(this.rightVec);

    let forwardSpeed = this.velocity.dot(this.forwardVec);
    let lateralSpeed = this.velocity.dot(this.rightVec);
    const prevForwardSpeed = forwardSpeed;

    // 2. Mini-turbo timer update
    if (this.boostTimer > 0) {
      this.boostTimer = Math.max(0, this.boostTimer - dt);
    }
    this.isBoosting = this.boostTimer > 0;

    // 3. Longitudinal acceleration, slope response, mini-turbo boost, braking, drag
    // Compute signed road grade along vehicle's heading (+ = uphill, - = downhill)
    const slopeGrade = THREE.MathUtils.clamp(
      -(
        this.forwardVec.x * this.surfaceNormal.x +
        this.forwardVec.z * this.surfaceNormal.z
      ) / Math.max(this.surfaceNormal.y, 0.25),
      -0.35,
      0.35
    );
    const slopeSpeedDelta = THREE.MathUtils.clamp(
      -slopeGrade * cfg.slopeMaxSpeedFactor,
      -cfg.slopeMaxSpeedDeltaCap,
      cfg.slopeMaxSpeedDeltaCap
    );

    const topSpeedCap =
      cfg.maxForwardSpeed +
      slopeSpeedDelta +
      (this.isBoosting ? cfg.miniTurboSpeedBonus : 0);
    const effectiveMaxSpeed = this.isOffRoad
      ? topSpeedCap * cfg.offRoadMaxSpeedRatio
      : topSpeedCap;

    this.isBraking = input.brake > 0.05 && forwardSpeed > 1.0;

    if (input.throttle > 0) {
      forwardSpeed += cfg.acceleration * input.throttle * dt;
    }
    if (this.isBoosting) {
      forwardSpeed += cfg.miniTurboAcceleration * dt;
    }
    if (input.brake > 0) {
      if (forwardSpeed > 0.5) {
        forwardSpeed -= cfg.braking * input.brake * dt;
        if (forwardSpeed < 0) forwardSpeed = 0;
      } else {
        forwardSpeed -= cfg.acceleration * 0.65 * input.brake * dt;
      }
    }

    // Apply terrain gravity along slope when moving (uphill resists, downhill accelerates)
    if (Math.abs(forwardSpeed) > 0.5 || input.throttle > 0) {
      forwardSpeed -= slopeGrade * cfg.slopeGravityFactor * dt;
    }

    if (input.throttle === 0 && input.brake === 0 && !this.isBoosting) {
      const dragStep = cfg.coastDrag * dt;
      if (Math.abs(forwardSpeed) <= dragStep) {
        forwardSpeed = 0;
      } else {
        forwardSpeed -= Math.sign(forwardSpeed) * dragStep;
      }
    }

    const offRoadFactor = this.isOffRoad ? cfg.offRoadDragMultiplier : 1.0;
    const airDrag = cfg.airDragFactor * forwardSpeed * Math.abs(forwardSpeed) * offRoadFactor;
    forwardSpeed -= airDrag * dt;

    if (forwardSpeed > effectiveMaxSpeed) {
      const pullRate = this.isOffRoad ? cfg.offRoadDecelRate : 3.2;
      forwardSpeed = THREE.MathUtils.lerp(
        forwardSpeed,
        effectiveMaxSpeed,
        1 - Math.exp(-pullRate * dt)
      );
    }
    forwardSpeed = THREE.MathUtils.clamp(
      forwardSpeed,
      -cfg.maxReverseSpeed,
      cfg.maxForwardSpeed + cfg.slopeMaxSpeedDeltaCap + cfg.miniTurboSpeedBonus
    );

    // 4. Arcade drift & mini-turbo charge/release
    const absForward = Math.abs(forwardSpeed);
    const wasDrifting = this.isDrifting;
    const wantsDrift =
      input.drift &&
      forwardSpeed >= cfg.driftEntryMinSpeed &&
      (Math.abs(input.steer) > 0.05 || Math.abs(lateralSpeed) > 2.5);
    this.isDrifting = wantsDrift;

    if (this.isDrifting) {
      forwardSpeed *= cfg.driftSpeedRetention;
      this.driftChargeTime += dt;
      this.isDriftCharged = this.driftChargeTime >= cfg.driftMiniTurboChargeSeconds;
    } else {
      if (wasDrifting && this.isDriftCharged && forwardSpeed >= cfg.driftEntryMinSpeed * 0.75) {
        this.boostTimer = cfg.miniTurboDuration;
        this.isBoosting = true;
      }
      this.driftChargeTime = 0;
      this.isDriftCharged = false;
    }

    // 5. Steering & yaw angular velocity with damping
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

    // 6. Recompose horizontal velocity & project onto updated heading basis for natural slip
    this.velocity
      .copy(this.forwardVec)
      .multiplyScalar(forwardSpeed)
      .addScaledVector(this.rightVec, lateralSpeed);

    this.getForwardVector(this.forwardVec);
    this.getRightVector(this.rightVec);

    forwardSpeed = this.velocity.dot(this.forwardVec);
    lateralSpeed = this.velocity.dot(this.rightVec);

    const lateralFriction = this.isDrifting
      ? cfg.driftLateralFriction
      : cfg.gripLateralFriction;
    lateralSpeed *= Math.exp(-lateralFriction * dt);

    if (this.isDrifting && Math.abs(lateralSpeed) > 0.5) {
      const counterAssist =
        Math.sign(lateralSpeed) * input.steer < 0 ? cfg.driftCounterSteerAssist : 0;
      lateralSpeed *= Math.exp(-counterAssist * dt);
    }

    // Clamp maximum slip angle when moving forward so tight corners & long drifts
    // never spin past 90 deg and flip the vehicle into backward travel
    const movingForwardBeforeTurn = prevForwardSpeed > 1.5;
    if (movingForwardBeforeTurn) {
      const horizSpeed = Math.hypot(forwardSpeed, lateralSpeed);
      if (horizSpeed > 1.0) {
        const maxSlipRad = THREE.MathUtils.degToRad(
          this.isDrifting ? cfg.maxDriftSlipAngleDeg : cfg.maxGripSlipAngleDeg
        );
        const currentSlipRad = Math.atan2(lateralSpeed, Math.max(forwardSpeed, 0.001));
        const clampedSlipRad = THREE.MathUtils.clamp(
          currentSlipRad,
          -maxSlipRad,
          maxSlipRad
        );
        if (forwardSpeed < 0 || Math.abs(currentSlipRad) > maxSlipRad) {
          forwardSpeed = Math.cos(clampedSlipRad) * horizSpeed;
          lateralSpeed = Math.sin(clampedSlipRad) * horizSpeed;
        }
      }
    }

    this.velocity
      .copy(this.forwardVec)
      .multiplyScalar(forwardSpeed)
      .addScaledVector(this.rightVec, lateralSpeed);
    this.velocity.y = 0;

    // 7. Integrate horizontal position
    this.position.addScaledVector(this.velocity, dt);

    // 8. Query 3D track elevation, surface normal & resolve guardrail collision
    const query = this.trackQuery.query(
      this.position,
      cfg.collisionRadius,
      this.lastQuery?.sampleIndex
    );
    this.lastQuery = query;
    this.isOffRoad = query.isOffRoad;
    this.position.y = query.groundY;
    this.surfaceNormal.copy(query.surfaceNormal);

    if (query.wallPenetration > 0) {
      // Push vehicle cleanly inside the guardrail boundary
      this.position.addScaledVector(query.wallNormal, query.wallPenetration);

      // Decompose velocity into inward normal + along-wall tangent so the car
      // bounces softly, slows down, and slides smoothly along the guardrail
      const vn = this.velocity.dot(query.wallNormal);
      if (vn < 0) {
        this.lastWallImpact = Math.abs(vn);
        this.wallTangentVel
          .copy(this.velocity)
          .addScaledVector(query.wallNormal, -vn);

        const totalSpeed = this.velocity.length();
        const impactRatio = totalSpeed > 0.1 ? Math.min(Math.abs(vn) / totalSpeed, 1) : 0;
        const slideFactor = THREE.MathUtils.lerp(
          cfg.wallSlideRetention,
          cfg.wallImpactScrub,
          impactRatio
        );

        this.velocity
          .copy(this.wallTangentVel)
          .multiplyScalar(slideFactor)
          .addScaledVector(query.wallNormal, -vn * cfg.wallBounce);
        this.angularVelocity *= 0.45;

        // Gently align heading toward the wall-slide direction so glancing wall impacts
        // don't leave the car pinned sideways or facing backward
        const slideSpeed = this.wallTangentVel.length();
        if (slideSpeed > 4.0) {
          const slideHeading = Math.atan2(-this.wallTangentVel.x, -this.wallTangentVel.z);
          let angleDiff = slideHeading - this.heading;
          while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
          while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
          if (Math.abs(angleDiff) < Math.PI * 0.65) {
            this.heading += angleDiff * 0.18;
            this.getForwardVector(this.forwardVec);
            this.getRightVector(this.rightVec);
          }
        }
      }

      forwardSpeed = this.velocity.dot(this.forwardVec);
      lateralSpeed = this.velocity.dot(this.rightVec);
    }

    this.forwardSpeed = forwardSpeed;
    this.lateralSpeed = lateralSpeed;
    this.longitudinalAccel = (forwardSpeed - prevForwardSpeed) / dt;
  }
}
