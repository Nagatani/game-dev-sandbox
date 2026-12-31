import * as THREE from 'three';
import { GAME_CONFIG } from '../config';
import { PlayerInputState } from '../core/Input';

export interface UmbrellaCollider {
  center: THREE.Vector3;
  normal: THREE.Vector3;
  radius: number;
  height: number;
}

/**
 * First-person player controller + translucent vinyl umbrella rig.
 * Handles walking bob, lateral sidewalk movement, mouse-driven damped tilt/height,
 * Space/LMB shrink animation, bump recoil reaction, and wetness accumulation.
 */
export class PlayerUmbrella {
  public readonly camera: THREE.PerspectiveCamera;
  public readonly umbrellaGroup = new THREE.Group();

  public x = 0;
  public z = 0; // Moves toward -Z
  public distance = 0;
  public walkSpeed: number = GAME_CONFIG.player.baseWalkSpeed;
  public wetness = 0;

  // Smoothed umbrella state (exposed for HUD / wetness / collision)
  public tiltRad = 0; // Positive = tilted right, negative = tilted left
  public heightOffset = 0;
  public lateralShift = 0;
  public shrinkAmount = 0; // 0 = open, 1 = shrunk
  public currentRadius: number = GAME_CONFIG.umbrella.openRadius;

  private lateralVel = 0;
  private bobPhase = 0;

  // Bump recoil spring state
  private recoilX = 0;
  private recoilZ = 0;
  private recoilTilt = 0;
  private shakeTimer = 0;

  private readonly canopyPivot = new THREE.Group();
  private readonly canopyScalable = new THREE.Group();
  private readonly rimMat: THREE.MeshStandardMaterial;

  private readonly colliderCenter = new THREE.Vector3();
  private readonly colliderNormal = new THREE.Vector3(0, 1, 0);
  private readonly tempQuat = new THREE.Quaternion();

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(
      GAME_CONFIG.camera.fov,
      aspect,
      GAME_CONFIG.camera.near,
      GAME_CONFIG.camera.far
    );

    const { rimMat } = this.buildVinylUmbrellaMesh();
    this.rimMat = rimMat;
    this.umbrellaGroup.add(this.canopyPivot);
  }

  public reset(): void {
    this.x = 0;
    this.z = 0;
    this.distance = 0;
    this.walkSpeed = GAME_CONFIG.player.baseWalkSpeed;
    this.wetness = 0;
    this.lateralVel = 0;
    this.bobPhase = 0;
    this.tiltRad = 0;
    this.heightOffset = 0;
    this.lateralShift = 0;
    this.shrinkAmount = 0;
    this.currentRadius = GAME_CONFIG.umbrella.openRadius;
    this.recoilX = 0;
    this.recoilZ = 0;
    this.recoilTilt = 0;
    this.shakeTimer = 0;
    this.syncTransforms();
  }

  public resize(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Triggers tactile recoil when bumping another pedestrian's umbrella.
   */
  public triggerBumpRecoil(hitFromX: number): void {
    const pushDir = hitFromX >= this.x ? -1 : 1;
    this.recoilX = pushDir * 0.16;
    this.recoilZ = 0.14;
    this.recoilTilt = pushDir * 0.32;
    this.shakeTimer = 0.24;
  }

  public step(input: PlayerInputState, dt: number): void {
    const pCfg = GAME_CONFIG.player;
    const uCfg = GAME_CONFIG.umbrella;
    const wCfg = GAME_CONFIG.wetness;

    // 1. Forward walking speed (auto-walk + W/S speed modulation)
    const targetSpeed =
      input.speedAdjust > 0
        ? pCfg.fastWalkSpeed
        : input.speedAdjust < 0
          ? pCfg.slowWalkSpeed
          : pCfg.baseWalkSpeed;
    this.walkSpeed = THREE.MathUtils.lerp(
      this.walkSpeed,
      targetSpeed,
      1 - Math.exp(-8 * dt)
    );

    const stepDist = this.walkSpeed * dt;
    this.z -= stepDist;
    this.distance += stepDist;
    this.bobPhase += stepDist * pCfg.bobFrequency * Math.PI * 2;

    // 2. Lateral sidewalk movement (A / D) clamped between left wall and right curb
    const targetLatVel = input.strafe * pCfg.strafeSpeed;
    this.lateralVel = THREE.MathUtils.lerp(
      this.lateralVel,
      targetLatVel,
      1 - Math.exp(-pCfg.strafeDamping * dt)
    );
    this.x = THREE.MathUtils.clamp(
      this.x + this.lateralVel * dt,
      -pCfg.lateralBound,
      pCfg.lateralBound
    );

    // 3. Mouse-driven damped umbrella tilt, lateral shift, height & shrink
    const follow = 1 - Math.exp(-uCfg.followSmoothness * dt);
    const targetTilt = input.mouseX * uCfg.maxTiltRad;
    const targetShift = input.mouseX * uCfg.maxLateralShift;
    const targetHeightOffset =
      input.mouseY >= 0
        ? input.mouseY * uCfg.maxHeightOffset
        : input.mouseY * Math.abs(uCfg.minHeightOffset);

    this.tiltRad = THREE.MathUtils.lerp(this.tiltRad, targetTilt, follow);
    this.lateralShift = THREE.MathUtils.lerp(this.lateralShift, targetShift, follow);
    this.heightOffset = THREE.MathUtils.lerp(this.heightOffset, targetHeightOffset, follow);

    const shrinkTarget = input.shrink ? 1 : 0;
    this.shrinkAmount = THREE.MathUtils.lerp(
      this.shrinkAmount,
      shrinkTarget,
      1 - Math.exp(-uCfg.shrinkSmoothness * dt)
    );
    this.currentRadius = THREE.MathUtils.lerp(
      uCfg.openRadius,
      uCfg.closedRadius,
      this.shrinkAmount
    );

    // 4. Decay bump recoil & camera shake
    const recoilDecay = Math.exp(-uCfg.recoilRecovery * dt);
    this.recoilX *= recoilDecay;
    this.recoilZ *= recoilDecay;
    this.recoilTilt *= recoilDecay;
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    }

    // 5. Wetness calculation based on tilt, lift & shrink exposure
    const absTilt = Math.abs(this.tiltRad);
    const tiltExcess =
      absTilt > wCfg.tiltSafeThresholdRad
        ? (absTilt - wCfg.tiltSafeThresholdRad) /
          (uCfg.maxTiltRad - wCfg.tiltSafeThresholdRad)
        : 0;
    const liftExcess =
      this.heightOffset > wCfg.liftSafeThreshold
        ? (this.heightOffset - wCfg.liftSafeThreshold) /
          (uCfg.maxHeightOffset - wCfg.liftSafeThreshold)
        : 0;

    const wetGain =
      tiltExcess * wCfg.tiltWetRate +
      liftExcess * wCfg.liftWetRate +
      this.shrinkAmount * wCfg.shrinkWetRate;

    if (wetGain > 0.05) {
      this.wetness = Math.min(wCfg.maxWetness, this.wetness + wetGain * dt);
    } else {
      this.wetness = Math.max(0, this.wetness - wCfg.dryRecoveryRate * dt);
    }

    this.syncTransforms();
  }

  public getCollider(): UmbrellaCollider {
    this.canopyPivot.updateMatrixWorld(true);
    this.canopyPivot.getWorldPosition(this.colliderCenter);
    this.canopyPivot.getWorldQuaternion(this.tempQuat);
    this.colliderNormal.set(0, 1, 0).applyQuaternion(this.tempQuat).normalize();

    return {
      center: this.colliderCenter,
      normal: this.colliderNormal,
      radius: this.currentRadius,
      height: this.colliderCenter.y,
    };
  }

  public getTiltDegrees(): number {
    return THREE.MathUtils.radToDeg(this.tiltRad);
  }

  public getCanopyHeight(): number {
    return GAME_CONFIG.umbrella.baseHeight + this.heightOffset;
  }

  private syncTransforms(): void {
    const pCfg = GAME_CONFIG.player;
    const uCfg = GAME_CONFIG.umbrella;

    const bobY = Math.sin(this.bobPhase) * pCfg.bobAmplitudeY;
    const bobX = Math.cos(this.bobPhase * 0.5) * pCfg.bobAmplitudeX;

    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTimer > 0) {
      const mag = (this.shakeTimer / 0.24) * 0.035;
      shakeX = (Math.random() - 0.5) * 2 * mag;
      shakeY = (Math.random() - 0.5) * 2 * mag;
    }

    // First-person camera with natural walking bob
    this.camera.position.set(
      this.x + bobX + shakeX,
      pCfg.eyeHeight + bobY + shakeY,
      this.z
    );
    this.camera.lookAt(
      this.x + bobX * 0.4,
      pCfg.eyeHeight - 0.08 + bobY * 0.4,
      this.z - 12
    );

    // Umbrella canopy world placement
    const canopyX = this.x + this.lateralShift + this.recoilX + bobX * 0.6;
    const canopyY = uCfg.baseHeight + this.heightOffset + bobY * 0.85;
    const canopyZ = this.z + uCfg.forwardOffset + this.recoilZ;

    this.canopyPivot.position.set(canopyX, canopyY, canopyZ);

    // Positive tiltRad leans the umbrella top to the right (-Z rotation in right-handed coords)
    const finalTilt = -(this.tiltRad + this.recoilTilt);
    // Subtle forward pitch when shrinking or recoil happens
    const pitch = -0.06 - this.recoilZ * 0.9;
    this.canopyPivot.rotation.set(pitch, 0, finalTilt);

    // Shrink animation: narrow X/Z radius while elongating Y slightly like a closing umbrella
    const radiusScale = this.currentRadius / uCfg.openRadius;
    const heightScale = 1 + this.shrinkAmount * 0.55;
    this.canopyScalable.scale.set(radiusScale, heightScale, radiusScale);

    // Subtle visual cue on rim when shrunk or bumping
    this.rimMat.emissiveIntensity = this.shakeTimer > 0 ? 1.2 : 0.2 + this.shrinkAmount * 0.35;
  }

  private buildVinylUmbrellaMesh(): { rimMat: THREE.MeshStandardMaterial } {
    const r = GAME_CONFIG.umbrella.openRadius;

    // 1. Translucent vinyl canopy dome (high clarity so player sees pedestrians ahead)
    const domeGeo = new THREE.SphereGeometry(
      r,
      16,
      10,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.42
    );
    domeGeo.scale(1, 0.52, 1);
    const domeMat = new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      roughness: 0.18,
      metalness: 0.08,
      transparent: true,
      opacity: GAME_CONFIG.umbrella.canopyOpacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const dome = new THREE.Mesh(domeGeo, domeMat);
    dome.position.y = -r * 0.12;
    this.canopyScalable.add(dome);

    // 2. Crisp white bias-tape rim ring so player can clearly judge umbrella edge clearance
    const rimRadius = r * Math.sin(Math.PI * 0.42);
    const rimY = r * 0.52 * Math.cos(Math.PI * 0.42) - r * 0.12;
    const rimGeo = new THREE.TorusGeometry(rimRadius, 0.011, 8, 28);
    rimGeo.rotateX(Math.PI / 2);
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0x93c5fd,
      emissiveIntensity: 0.2,
      roughness: 0.4,
    });
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.position.y = rimY;
    this.canopyScalable.add(rim);

    // 3. Eight slender ribs fanning from top ferrule to the rim
    const ribMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.65,
      roughness: 0.3,
    });
    const topY = r * 0.52 - r * 0.12;
    const ribCount = 8;
    for (let i = 0; i < ribCount; i++) {
      const ang = (i / ribCount) * Math.PI * 2;
      const end = new THREE.Vector3(Math.cos(ang) * rimRadius, rimY, Math.sin(ang) * rimRadius);
      const start = new THREE.Vector3(0, topY, 0);
      const dir = new THREE.Vector3().subVectors(end, start);
      const len = dir.length();

      const ribGeo = new THREE.CylinderGeometry(0.004, 0.004, len, 5);
      const rib = new THREE.Mesh(ribGeo, ribMat);
      rib.position.copy(start).addScaledVector(dir, 0.5);
      rib.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      this.canopyScalable.add(rib);
    }

    this.canopyPivot.add(this.canopyScalable);

    // 4. Center metal shaft + white plastic grip visible at lower-right periphery
    const shaftGeo = new THREE.CylinderGeometry(0.007, 0.007, 0.82, 8);
    const shaft = new THREE.Mesh(shaftGeo, ribMat);
    shaft.position.set(0, topY - 0.38, 0);
    this.canopyPivot.add(shaft);

    const gripGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.14, 8);
    const gripMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55 });
    const grip = new THREE.Mesh(gripGeo, gripMat);
    grip.position.set(0, topY - 0.82, 0);
    this.canopyPivot.add(grip);

    return { rimMat };
  }
}
