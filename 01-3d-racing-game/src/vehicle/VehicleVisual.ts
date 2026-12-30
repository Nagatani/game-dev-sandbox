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

  constructor(rig: VehicleRig) {
    this.rig = rig;
  }

  public sync(physics: VehiclePhysics, dt: number): void {
    const cfg = GAME_CONFIG.vehicle;

    // Position & heading
    this.rig.root.position.copy(physics.position);
    this.rig.root.rotation.y = physics.heading;

    // Smooth visual front-wheel steering angle
    const targetSteer = physics.steerInput * cfg.maxVisualSteerAngle;
    this.smoothedSteer = THREE.MathUtils.lerp(
      this.smoothedSteer,
      targetSteer,
      1 - Math.exp(-14 * dt)
    );
    for (const pivot of this.rig.frontWheelPivots) {
      pivot.rotation.y = this.smoothedSteer;
    }

    // Spin wheels based on forward speed
    this.wheelSpinAngle -= (physics.forwardSpeed / cfg.wheelRadius) * dt;
    for (const wheel of this.rig.wheels) {
      wheel.rotation.x = this.wheelSpinAngle;
    }

    // Subtle arcade body roll (lateral slip + cornering) & pitch (acceleration / braking)
    const targetRoll = THREE.MathUtils.clamp(
      (physics.lateralSpeed * 0.65 - physics.angularVelocity * 2.4) * cfg.bodyRollFactor,
      -0.14,
      0.14
    );
    const targetPitch = THREE.MathUtils.clamp(
      physics.longitudinalAccel * cfg.bodyPitchFactor,
      -0.06,
      0.06
    );

    const smooth = 1 - Math.exp(-10 * dt);
    this.smoothedRoll = THREE.MathUtils.lerp(this.smoothedRoll, targetRoll, smooth);
    this.smoothedPitch = THREE.MathUtils.lerp(this.smoothedPitch, targetPitch, smooth);

    this.rig.chassis.rotation.z = this.smoothedRoll;
    this.rig.chassis.rotation.x = this.smoothedPitch;

    // Brake / drift tail light glow (triggers subtle selective bloom when > 1.0)
    this.rig.brakeLightMaterial.emissiveIntensity =
      physics.isBraking || physics.isDrifting ? 2.4 : 0.4;
  }
}
