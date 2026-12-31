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
 * rib-length-preserving shrink animation, tactile bump knockback/spring recoil, and wetness.
 */
export class PlayerUmbrella {
  public readonly camera: THREE.PerspectiveCamera;
  public readonly umbrellaGroup = new THREE.Group();

  public x = 0;
  public z = 0; // Moves toward -Z
  public distance = 0;
  public dryDistance = 0;
  public cruiseSpeed: number = GAME_CONFIG.player.startWalkSpeed;
  public walkSpeed: number = GAME_CONFIG.player.startWalkSpeed;
  public wetness = 0;
  public isGettingWet = false;

  // Visual rim proximity warning state (0 = safe, 1 = close/smart zone, 2 = danger/hit)
  public rimAlertLevel: 0 | 1 | 2 = 0;

  // Smoothed umbrella state (exposed for HUD / wetness / collision)
  public tiltRad = 0; // Positive = tilted right, negative = tilted left
  public heightOffset = 0;
  public lateralShift = 0;
  public shrinkAmount = 0; // 0 = open, 1 = shrunk
  public currentRadius: number = GAME_CONFIG.umbrella.openRadius;

  public lateralVel = 0;
  private bobPhase = 0;
  private rainPatterTime = 0;

  // Tactile bump recoil (underdamped spring for umbrella + body/camera knockback)
  private recoilX = 0;
  private recoilXVel = 0;
  private recoilZ = 0;
  private recoilZVel = 0;
  private recoilTilt = 0;
  private recoilTiltVel = 0;
  private cameraRollRecoil = 0;
  private cameraKickZ = 0;
  private shakeTimer = 0;
  private wallScrapeCooldown = 0;
  private poleBumpCooldown = 0;
  /** True on the fixed step when the umbrella rim bumps the left sidewalk wall */
  public justBumpedWall = false;
  /** True on the fixed step when the umbrella hits a right-side street lamp pole */
  public justBumpedPole = false;

  private readonly canopyPivot = new THREE.Group();
  private readonly canopyTopAnchor = new THREE.Group();
  private readonly rimMat: THREE.MeshStandardMaterial;

  // Rib geometry constants so shrinking preserves true rib length instead of squashing
  private readonly openRimRadius: number;
  private readonly openDropHeight: number;
  private readonly ribLength: number;

  private readonly colliderCenter = new THREE.Vector3();
  private readonly colliderNormal = new THREE.Vector3(0, 1, 0);
  private readonly tempQuat = new THREE.Quaternion();

  constructor(aspect: number) {
    this.camera = new THREE.PerspectiveCamera(
      aspect < 0.85 ? GAME_CONFIG.camera.portraitFov : GAME_CONFIG.camera.fov,
      aspect,
      GAME_CONFIG.camera.near,
      GAME_CONFIG.camera.far
    );

    const r = GAME_CONFIG.umbrella.openRadius;
    const domeAngle = Math.PI * 0.42;
    this.openRimRadius = r * Math.sin(domeAngle);
    this.openDropHeight = r * 0.54 * (1 - Math.cos(domeAngle));
    this.ribLength = Math.hypot(this.openRimRadius, this.openDropHeight);

    const { rimMat } = this.buildVinylUmbrellaMesh();
    this.rimMat = rimMat;
    this.umbrellaGroup.add(this.canopyPivot);
  }

  public reset(): void {
    this.x = 0;
    this.z = 0;
    this.distance = 0;
    this.dryDistance = 0;
    this.cruiseSpeed = GAME_CONFIG.player.startWalkSpeed;
    this.walkSpeed = GAME_CONFIG.player.startWalkSpeed;
    this.wetness = 0;
    this.isGettingWet = false;
    this.rimAlertLevel = 0;
    this.lateralVel = 0;
    this.bobPhase = 0;
    this.tiltRad = 0;
    this.heightOffset = 0;
    this.lateralShift = 0;
    this.shrinkAmount = 0;
    this.currentRadius = GAME_CONFIG.umbrella.openRadius;
    this.recoilX = 0;
    this.recoilXVel = 0;
    this.recoilZ = 0;
    this.recoilZVel = 0;
    this.recoilTilt = 0;
    this.recoilTiltVel = 0;
    this.cameraRollRecoil = 0;
    this.cameraKickZ = 0;
    this.shakeTimer = 0;
    this.wallScrapeCooldown = 0;
    this.poleBumpCooldown = 0;
    this.justBumpedWall = false;
    this.justBumpedPole = false;
    this.syncTransforms();
  }

  public resize(aspect: number): void {
    this.camera.aspect = aspect;
    // Widen FOV slightly on portrait mobile screens so sidewalk edges remain clearly visible
    this.camera.fov =
      aspect < 0.85 ? GAME_CONFIG.camera.portraitFov : GAME_CONFIG.camera.fov;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Triggers tactile knockback when bumping another pedestrian's umbrella or body.
   * Slows down both current walkSpeed and progressive cruiseSpeed.
   */
  public triggerBumpRecoil(hitFromX: number, severity: 'umbrella' | 'body' = 'umbrella'): void {
    const pCfg = GAME_CONFIG.player;
    const pushDir = hitFromX >= this.x ? -1 : 1;
    const isHeavy = severity === 'body';

    // Impact hierarchy: Body (full stop) > Umbrella > Pole > Wall
    const retention = isHeavy ? pCfg.impactRetention.body : pCfg.impactRetention.umbrella;
    const cruiseDrop = isHeavy ? pCfg.impactCruiseDrop.body : pCfg.impactCruiseDrop.umbrella;

    this.cruiseSpeed = Math.max(pCfg.startWalkSpeed * 0.78, this.cruiseSpeed - cruiseDrop);
    this.walkSpeed = this.walkSpeed * retention;
    this.lateralVel += pushDir * (isHeavy ? 3.2 : 2.2);

    // Spring-driven umbrella bounce
    this.recoilXVel += pushDir * (isHeavy ? 2.9 : 2.1);
    this.recoilZVel += isHeavy ? 2.6 : 1.8;
    this.recoilTiltVel += pushDir * (isHeavy ? 6.2 : 4.5);

    // Camera impact feel
    this.cameraRollRecoil = pushDir * (isHeavy ? 0.062 : 0.038);
    this.cameraKickZ = isHeavy ? 0.15 : 0.08;
    this.shakeTimer = isHeavy ? 0.34 : 0.22;
  }

  public step(input: PlayerInputState, dt: number): void {
    const pCfg = GAME_CONFIG.player;
    const uCfg = GAME_CONFIG.umbrella;
    const wCfg = GAME_CONFIG.wetness;

    // 1. Progressive walking speed + natural jogging-start acceleration (no W/S override)
    this.cruiseSpeed = Math.min(
      pCfg.maxCruiseSpeed,
      this.cruiseSpeed + pCfg.cruiseAcceleration * dt
    );
    const targetSpeed = this.cruiseSpeed;

    if (this.walkSpeed < targetSpeed) {
      this.walkSpeed = Math.min(targetSpeed, this.walkSpeed + pCfg.recoveryAcceleration * dt);
    } else if (this.walkSpeed > targetSpeed) {
      this.walkSpeed = targetSpeed;
    }

    const stepDist = this.walkSpeed * dt;
    this.z -= stepDist;
    this.distance += stepDist;
    const strideHz = pCfg.bobBaseHz + this.walkSpeed * pCfg.bobSpeedHzFactor;
    this.bobPhase += dt * strideHz * Math.PI * 2;
    this.rainPatterTime += dt;

    // 2. Lateral sidewalk movement:
    //    - On touch screens, player glides naturally toward the touched screen X coordinate
    //    - On keyboard, A / D applies smooth lateral velocity
    let targetLatVel = input.strafe * pCfg.strafeSpeed;
    if (input.touchTargetX !== null && input.strafe === 0) {
      const desiredX = input.touchTargetX * pCfg.lateralBound;
      const err = desiredX - this.x;
      targetLatVel = THREE.MathUtils.clamp(
        err * pCfg.touchFollowGain,
        -pCfg.strafeSpeed * 1.25,
        pCfg.strafeSpeed * 1.25
      );
    }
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

    // 3. Mouse / Touch-driven damped umbrella tilt, lateral shift, height & shrink
    //    (Right-click or Guard area tilts the umbrella ~90 deg horizontally as a full roadside shield)
    const follow = 1 - Math.exp(-uCfg.followSmoothness * dt);
    const targetTilt = input.guard ? uCfg.guardTiltRad : input.aimX * uCfg.maxTiltRad;
    const targetShift = input.guard
      ? uCfg.guardLateralShift
      : input.aimX * uCfg.maxLateralShift;
    const targetHeightOffset = input.guard
      ? uCfg.guardHeightOffset
      : input.aimY >= 0
        ? input.aimY * uCfg.maxHeightOffset
        : input.aimY * Math.abs(uCfg.minHeightOffset);

    this.tiltRad = THREE.MathUtils.lerp(this.tiltRad, targetTilt, follow);
    this.lateralShift = THREE.MathUtils.lerp(this.lateralShift, targetShift, follow);
    this.heightOffset = THREE.MathUtils.lerp(this.heightOffset, targetHeightOffset, follow);

    // Keep umbrella open while actively guarding with right-click
    const shrinkTarget = input.shrink && !input.guard ? 1 : 0;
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

    // 3.5. Left sidewalk wall & right street-lamp pole collision (no life penalty: slow + bounce)
    this.justBumpedWall = false;
    this.justBumpedPole = false;
    if (this.wallScrapeCooldown > 0) {
      this.wallScrapeCooldown = Math.max(0, this.wallScrapeCooldown - dt);
    }
    if (this.poleBumpCooldown > 0) {
      this.poleBumpCooldown = Math.max(0, this.poleBumpCooldown - dt);
    }

    const halfSidewalk = GAME_CONFIG.world.sidewalkWidth * 0.5;
    const leftWallX = -halfSidewalk;
    const canopyCenterX = this.x + this.lateralShift + this.recoilX;
    const canopyCenterZ = this.z + uCfg.forwardOffset + this.recoilZ;

    // Effective horizontal extent accounting for both tilted rim and top tip protrusion
    const cosTilt = Math.abs(Math.cos(this.tiltRad));
    const sinTilt = Math.abs(Math.sin(this.tiltRad));
    const horizHalfWidth = Math.max(
      this.currentRadius * cosTilt,
      (this.openDropHeight + 0.08) * sinTilt
    );

    // Left wall check
    const leftEdgeX = canopyCenterX - horizHalfWidth;
    if (leftEdgeX < leftWallX) {
      const penetration = leftWallX - leftEdgeX;
      this.x = THREE.MathUtils.clamp(
        this.x + penetration * 0.85,
        -pCfg.lateralBound,
        pCfg.lateralBound
      );
      this.walkSpeed = Math.max(1.2, this.walkSpeed * Math.exp(-4.5 * dt));

      if (this.wallScrapeCooldown <= 0 && penetration > 0.015) {
        this.wallScrapeCooldown = 0.36;
        this.justBumpedWall = true;
        this.cruiseSpeed = Math.max(
          pCfg.startWalkSpeed * 0.9,
          this.cruiseSpeed - pCfg.impactCruiseDrop.wall
        );
        this.walkSpeed = this.walkSpeed * pCfg.impactRetention.wall;
        this.lateralVel = Math.max(this.lateralVel, 1.35);
        this.recoilXVel += 1.45;
        this.recoilZVel += 0.9;
        this.recoilTiltVel += 2.8;
        this.cameraRollRecoil = 0.025;
        this.shakeTimer = Math.max(this.shakeTimer, 0.14);
      }
    }

    // Right street-lamp pole check (poles sit at x = halfSidewalk + 0.16, z = 12 - i * lampInterval)
    const lampInterval = GAME_CONFIG.world.lampInterval;
    const poleX = halfSidewalk + 0.16;
    const poleRadius = 0.09;
    const nearestPoleIdx = Math.round((12 - canopyCenterZ) / lampInterval);
    const nearestPoleZ = 12 - nearestPoleIdx * lampInterval;
    const dzPole = Math.abs(canopyCenterZ - nearestPoleZ);
    const rightEdgeX = canopyCenterX + horizHalfWidth;

    if (dzPole <= this.currentRadius + poleRadius && rightEdgeX > poleX - poleRadius) {
      const penetration = rightEdgeX - (poleX - poleRadius);
      this.x = THREE.MathUtils.clamp(
        this.x - penetration * 0.85,
        -pCfg.lateralBound,
        pCfg.lateralBound
      );

      if (this.poleBumpCooldown <= 0 && penetration > 0.01) {
        this.poleBumpCooldown = 0.45;
        this.justBumpedPole = true;
        this.cruiseSpeed = Math.max(
          pCfg.startWalkSpeed * 0.85,
          this.cruiseSpeed - pCfg.impactCruiseDrop.pole
        );
        this.walkSpeed = this.walkSpeed * pCfg.impactRetention.pole;
        this.lateralVel = Math.min(this.lateralVel, -1.65);
        this.recoilXVel -= 1.8;
        this.recoilZVel += 1.5;
        this.recoilTiltVel -= 3.4;
        this.cameraRollRecoil = -0.032;
        this.shakeTimer = Math.max(this.shakeTimer, 0.18);
      }
    }

    // 4. Underdamped spring recovery for umbrella recoil + camera kick decay
    const stiffness = 135;
    const damping = 11.5;

    this.recoilXVel += (-stiffness * this.recoilX - damping * this.recoilXVel) * dt;
    this.recoilX += this.recoilXVel * dt;

    this.recoilZVel += (-stiffness * this.recoilZ - damping * this.recoilZVel) * dt;
    this.recoilZ += this.recoilZVel * dt;

    this.recoilTiltVel += (-stiffness * this.recoilTilt - damping * this.recoilTiltVel) * dt;
    this.recoilTilt += this.recoilTiltVel * dt;

    const camDecay = Math.exp(-9.5 * dt);
    this.cameraRollRecoil *= camDecay;
    this.cameraKickZ *= camDecay;
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    }

    // 5. Wetness calculation based on tilt, lift & shrink exposure
    const absTilt = Math.abs(this.tiltRad);
    const tiltExcess =
      absTilt > wCfg.tiltSafeThresholdRad
        ? Math.min(
            1.2,
            (absTilt - wCfg.tiltSafeThresholdRad) /
              (uCfg.maxTiltRad - wCfg.tiltSafeThresholdRad)
          )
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
      this.isGettingWet = true;
      this.wetness = Math.min(wCfg.maxWetness, this.wetness + wetGain * dt);
    } else {
      this.isGettingWet = false;
      this.dryDistance += stepDist;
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

    const camBobY = Math.sin(this.bobPhase) * pCfg.cameraBobAmplitudeY;
    const camBobX = Math.cos(this.bobPhase * 0.5) * pCfg.cameraBobAmplitudeX;
    const umbBobY = Math.sin(this.bobPhase - 0.35) * pCfg.umbrellaBobAmplitudeY;
    const umbBobX = Math.cos(this.bobPhase * 0.5 - 0.35) * pCfg.umbrellaBobAmplitudeX;

    let shakeX = 0;
    let shakeY = 0;
    if (this.shakeTimer > 0) {
      const mag = (this.shakeTimer / 0.28) * 0.026;
      shakeX = (Math.random() - 0.5) * 2 * mag;
      shakeY = (Math.random() - 0.5) * 2 * mag;
    }

    // Stabilized natural first-person camera (minimal head bob, slight umbrella bounce)
    this.camera.position.set(
      this.x + camBobX + shakeX,
      pCfg.eyeHeight + camBobY + shakeY,
      this.z + this.cameraKickZ
    );
    this.camera.lookAt(
      this.x + camBobX * 0.3,
      pCfg.eyeHeight - 0.08 + camBobY * 0.3,
      this.z - 12
    );
    this.camera.rotation.z += this.cameraRollRecoil;

    // Subtle raindrop patter vibration on the open vinyl canopy
    const patterAmp = (1 - this.shrinkAmount * 0.7) * 0.0028;
    const patterY =
      (Math.sin(this.rainPatterTime * 29) + Math.cos(this.rainPatterTime * 47) * 0.6) *
      patterAmp;
    const patterTilt = Math.sin(this.rainPatterTime * 37) * patterAmp * 1.4;

    // Umbrella canopy world placement
    const canopyX = this.x + this.lateralShift + this.recoilX + umbBobX;
    const canopyY = uCfg.baseHeight + this.heightOffset + umbBobY + patterY;
    const canopyZ = this.z + uCfg.forwardOffset + this.recoilZ;

    this.canopyPivot.position.set(canopyX, canopyY, canopyZ);

    const finalTilt = -(this.tiltRad + this.recoilTilt) + patterTilt;
    const pitch = -0.06 - this.recoilZ * 1.1;
    this.canopyPivot.rotation.set(pitch, 0, finalTilt);

    // Rib-length-preserving shrink animation anchored at the umbrella top tip
    const radiusScale = this.currentRadius / uCfg.openRadius;
    const currentRimRadius = this.openRimRadius * radiusScale;
    const currentDropHeight = Math.sqrt(
      Math.max(0.01, this.ribLength * this.ribLength - currentRimRadius * currentRimRadius)
    );
    const heightScale = currentDropHeight / this.openDropHeight;
    this.canopyTopAnchor.scale.set(radiusScale, heightScale, radiusScale);

    // Clear visual clearance cue on the umbrella rim:
    // White/sky = safe, Amber = close (smart-pass zone), Red = danger / impact
    if (this.shakeTimer > 0 || this.rimAlertLevel === 2) {
      this.rimMat.color.setHex(0xfca5a5);
      this.rimMat.emissive.setHex(0xef4444);
      this.rimMat.emissiveIntensity = 1.65;
    } else if (this.rimAlertLevel === 1) {
      this.rimMat.color.setHex(0xfde68a);
      this.rimMat.emissive.setHex(0xf59e0b);
      this.rimMat.emissiveIntensity = 1.1;
    } else {
      this.rimMat.color.setHex(0xf8fafc);
      this.rimMat.emissive.setHex(0x93c5fd);
      this.rimMat.emissiveIntensity = 0.25 + this.shrinkAmount * 0.35;
    }
  }

  private buildVinylUmbrellaMesh(): { rimMat: THREE.MeshStandardMaterial } {
    const r = GAME_CONFIG.umbrella.openRadius;
    const domeAngle = Math.PI * 0.42;
    const topY = this.openDropHeight; // Top tip sits above canopyPivot center (y = 0 at rim level)

    // Anchor at the top tip of the umbrella so scaling Y extends strictly downward toward the handle
    this.canopyTopAnchor.position.set(0, topY, 0);
    this.canopyPivot.add(this.canopyTopAnchor);

    // 1. Translucent vinyl canopy dome (positioned so its apex is at y = 0 inside canopyTopAnchor)
    const domeGeo = new THREE.SphereGeometry(r, 16, 10, 0, Math.PI * 2, 0, domeAngle);
    domeGeo.scale(1, 0.54, 1);
    // Shift geometry so the apex (originally at y = r * 0.54) sits at y = 0
    domeGeo.translate(0, -r * 0.54, 0);

    const domeMat = new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      roughness: 0.12,
      metalness: 0.15,
      envMapIntensity: 1.55,
      transparent: true,
      opacity: GAME_CONFIG.umbrella.canopyOpacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const dome = new THREE.Mesh(domeGeo, domeMat);
    this.canopyTopAnchor.add(dome);

    // 2. Crisp white bias-tape rim ring at y = -openDropHeight
    const rimGeo = new THREE.TorusGeometry(this.openRimRadius, 0.011, 8, 28);
    rimGeo.rotateX(Math.PI / 2);
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0x93c5fd,
      emissiveIntensity: 0.2,
      roughness: 0.4,
    });
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.position.y = -this.openDropHeight;
    this.canopyTopAnchor.add(rim);

    // 3. Eight slender ribs fanning downward from the top apex (0, 0, 0) to the rim
    const ribMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.65,
      roughness: 0.3,
    });
    const ribCount = 8;
    for (let i = 0; i < ribCount; i++) {
      const ang = (i / ribCount) * Math.PI * 2;
      const end = new THREE.Vector3(
        Math.cos(ang) * this.openRimRadius,
        -this.openDropHeight,
        Math.sin(ang) * this.openRimRadius
      );
      const len = end.length();

      const ribGeo = new THREE.CylinderGeometry(0.004, 0.004, len, 5);
      const rib = new THREE.Mesh(ribGeo, ribMat);
      rib.position.copy(end).multiplyScalar(0.5);
      rib.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        end.clone().normalize()
      );
      this.canopyTopAnchor.add(rib);
    }

    // 4. Center metal shaft, top ferrule & handle (outside canopyTopAnchor so they never distort)
    const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.012, 0.08, 8), ribMat);
    ferrule.position.set(0, topY + 0.04, 0);
    this.canopyPivot.add(ferrule);

    const shaftGeo = new THREE.CylinderGeometry(0.007, 0.007, 0.86, 8);
    const shaft = new THREE.Mesh(shaftGeo, ribMat);
    shaft.position.set(0, topY - 0.43, 0);
    this.canopyPivot.add(shaft);

    const gripGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.14, 8);
    const gripMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55 });
    const grip = new THREE.Mesh(gripGeo, gripMat);
    grip.position.set(0, topY - 0.88, 0);
    this.canopyPivot.add(grip);

    return { rimMat };
  }
}
