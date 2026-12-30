import * as THREE from 'three';
import { GAME_CONFIG } from '../config';
import { VehicleRig } from '../assets/AssetFactory';
import { VehiclePhysics } from './VehiclePhysics';

export class VehicleVisual {
  public readonly rig: VehicleRig;
  private smoothedSteer = 0;
  private smoothedRoll = 0;
  private smoothedPitch = 0;
  private wheelSpinAngle = 0;

  private readonly smoothedNormal = new THREE.Vector3(0, 1, 0);
  private readonly forwardVec = new THREE.Vector3();
  private readonly rightVec = new THREE.Vector3();
  private readonly backVec = new THREE.Vector3();
  private readonly basisMatrix = new THREE.Matrix4();
  private readonly targetQuat = new THREE.Quaternion();

  constructor(rig: VehicleRig) {
    this.rig = rig;
  }

  public snap(physics: VehiclePhysics): void {
    this.smoothedNormal.copy(physics.surfaceNormal).normalize();
    this.smoothedSteer = 0;
    this.smoothedRoll = 0;
    this.smoothedPitch = 0;
    this.sync(physics, 1 / 60);
  }

  public sync(physics: VehiclePhysics, dt: number): void {
    const cfg = GAME_CONFIG.vehicle;

    // 1. Align vehicle root cleanly to 3D road elevation & slope surface normal
    this.rig.root.position.copy(physics.position);

    const normalSmooth = 1 - Math.exp(-12 * dt);
    this.smoothedNormal.lerp(physics.surfaceNormal, normalSmooth).normalize();

    // Project vehicle heading onto the road surface plane
    physics.getForwardVector(this.forwardVec);
    const dot = this.forwardVec.dot(this.smoothedNormal);
    this.forwardVec.addScaledVector(this.smoothedNormal, -dot).normalize();

    this.rightVec.crossVectors(this.forwardVec, this.smoothedNormal).normalize();
    this.backVec.copy(this.forwardVec).negate();

    // Local vehicle axes: +X = right, +Y = surface normal, -Z = forward (+Z = back)
    this.basisMatrix.makeBasis(this.rightVec, this.smoothedNormal, this.backVec);
    this.targetQuat.setFromRotationMatrix(this.basisMatrix);
    this.rig.root.quaternion.copy(this.targetQuat);

    // 2. Smooth visual front-wheel steering angle
    const targetSteer = physics.steerInput * cfg.maxVisualSteerAngle;
    this.smoothedSteer = THREE.MathUtils.lerp(
      this.smoothedSteer,
      targetSteer,
      1 - Math.exp(-14 * dt)
    );
    for (const pivot of this.rig.frontWheelPivots) {
      pivot.rotation.y = this.smoothedSteer;
    }

    // 3. Spin wheels based on forward speed
    this.wheelSpinAngle -= (physics.forwardSpeed / cfg.wheelRadius) * dt;
    for (const wheel of this.rig.wheels) {
      wheel.rotation.x = this.wheelSpinAngle;
    }

    // 4. Visual-only body roll (lean toward outside of turn) & pitch (squat on accel / dive on brake)
    // In right-handed +Z-back coords, negative rotation.z leans the top (+Y) toward +X (right/outside of a left turn)
    const targetRoll = THREE.MathUtils.clamp(
      -(physics.angularVelocity * 2.4 + physics.lateralSpeed * 0.35) * cfg.bodyRollFactor,
      -0.14,
      0.14
    );
    const targetPitch = THREE.MathUtils.clamp(
      physics.longitudinalAccel * cfg.bodyPitchFactor,
      -0.07,
      0.07
    );

    const smooth = 1 - Math.exp(-10 * dt);
    this.smoothedRoll = THREE.MathUtils.lerp(this.smoothedRoll, targetRoll, smooth);
    this.smoothedPitch = THREE.MathUtils.lerp(this.smoothedPitch, targetPitch, smooth);

    this.rig.chassis.rotation.z = this.smoothedRoll;
    this.rig.chassis.rotation.x = this.smoothedPitch;

    // 5. Brake / drift / boost tail light glow
    this.rig.brakeLightMaterial.emissiveIntensity =
      physics.isBraking || physics.isDrifting || physics.isBoosting ? 2.5 : 0.4;
  }
}
