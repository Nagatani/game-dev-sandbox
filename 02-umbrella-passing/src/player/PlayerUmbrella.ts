import * as THREE from 'three';
import { GAME_CONFIG } from '../config';
import { disposeObject3D } from '../core/Dispose';
import { PlayerInputState } from '../core/Input';
import {
  createCanopyTexture,
  getUmbrellaSkin,
  UmbrellaSkinDef,
  UmbrellaSkinId,
} from './UmbrellaSkins';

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
  private readonly canopySkinRoot = new THREE.Group();
  private readonly shaftGroup = new THREE.Group();
  private runnerRing: THREE.Mesh | null = null;
  private rimMat!: THREE.MeshStandardMaterial;
  private currentSkin: UmbrellaSkinDef = getUmbrellaSkin('clear_vinyl');
  private baseFov: number;
  private currentFov: number;

  // Lightweight 3D rim water-sparkle burst particles (Smart Pass / Guard / Bump)
  private readonly sparkleMesh: THREE.InstancedMesh;
  private readonly sparkles: {
    active: boolean;
    age: number;
    life: number;
    pos: THREE.Vector3;
    vel: THREE.Vector3;
  }[] = [];
  private sparkleCursor = 0;
  private readonly sparkleDummy = new THREE.Object3D();
  private readonly sparkleColor = new THREE.Color();

  // Rib geometry constants so shrinking preserves true rib length instead of squashing
  private readonly openRimRadius: number;
  private readonly openDropHeight: number;
  private readonly ribLength: number;

  private readonly colliderCenter = new THREE.Vector3();
  private readonly colliderNormal = new THREE.Vector3(0, 1, 0);
  private readonly tempQuat = new THREE.Quaternion();

  constructor(aspect: number, initialSkinId: UmbrellaSkinId = 'clear_vinyl') {
    this.baseFov = aspect < 0.85 ? GAME_CONFIG.camera.portraitFov : GAME_CONFIG.camera.fov;
    this.currentFov = this.baseFov;
    this.camera = new THREE.PerspectiveCamera(
      this.baseFov,
      aspect,
      GAME_CONFIG.camera.near,
      GAME_CONFIG.camera.far
    );

    const r = GAME_CONFIG.umbrella.openRadius;
    const domeAngle = Math.PI * 0.42;
    this.openRimRadius = r * Math.sin(domeAngle);
    this.openDropHeight = r * 0.54 * (1 - Math.cos(domeAngle));
    this.ribLength = Math.hypot(this.openRimRadius, this.openDropHeight);

    this.canopyTopAnchor.position.set(0, this.openDropHeight, 0);
    this.canopyTopAnchor.add(this.canopySkinRoot);
    this.canopyPivot.add(this.canopyTopAnchor);
    this.canopyPivot.add(this.shaftGroup);
    this.umbrellaGroup.add(this.canopyPivot);

    // Water-sparkle burst instanced mesh (world space inside umbrellaGroup)
    const sparkleCount = 42;
    const sparkleGeo = new THREE.OctahedronGeometry(0.022, 0);
    const sparkleMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkleMesh = new THREE.InstancedMesh(sparkleGeo, sparkleMat, sparkleCount);
    this.sparkleMesh.frustumCulled = false;
    const initColor = new THREE.Color(0xffffff);
    for (let i = 0; i < sparkleCount; i++) {
      this.sparkles.push({
        active: false,
        age: 0,
        life: 0.45,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
      });
      this.hideSparkle(i);
      this.sparkleMesh.setColorAt(i, initColor);
    }
    this.sparkleMesh.instanceMatrix.needsUpdate = true;
    if (this.sparkleMesh.instanceColor) {
      this.sparkleMesh.instanceColor.needsUpdate = true;
    }
    this.umbrellaGroup.add(this.sparkleMesh);

    this.applySkin(initialSkinId);
  }

  public applySkin(skinId: UmbrellaSkinId): void {
    this.currentSkin = getUmbrellaSkin(skinId);

    // Dispose and clear previous skin meshes
    while (this.canopySkinRoot.children.length > 0) {
      const child = this.canopySkinRoot.children[0];
      this.canopySkinRoot.remove(child);
      disposeObject3D(child);
    }
    while (this.shaftGroup.children.length > 0) {
      const child = this.shaftGroup.children[0];
      this.shaftGroup.remove(child);
      disposeObject3D(child);
    }

    this.buildVinylUmbrellaMesh(this.currentSkin);
  }

  public triggerSpeedBoost(deltaSpeed: number): void {
    const pCfg = GAME_CONFIG.player;
    this.cruiseSpeed = Math.min(pCfg.maxCruiseSpeed, this.cruiseSpeed + deltaSpeed * 0.65);
    this.walkSpeed = Math.min(pCfg.maxCruiseSpeed + 0.5, this.walkSpeed + deltaSpeed);
  }

  /**
   * Emits a brief ring of glistening water droplets / sparkles from the umbrella rim.
   */
  public triggerRimSparkle(colorHex: number, count = 14): void {
    this.canopyPivot.updateMatrixWorld(true);
    const center = new THREE.Vector3();
    this.canopyPivot.getWorldPosition(center);
    this.sparkleColor.setHex(colorHex);

    for (let i = 0; i < count; i++) {
      const s = this.sparkles[this.sparkleCursor];
      const idx = this.sparkleCursor;
      this.sparkleCursor = (this.sparkleCursor + 1) % this.sparkles.length;

      const ang = (i / count) * Math.PI * 2 + Math.random() * 0.35;
      const r = this.currentRadius * 0.92;
      s.active = true;
      s.age = 0;
      s.life = 0.28 + Math.random() * 0.24;
      s.pos.set(
        center.x + Math.cos(ang) * r,
        center.y + (Math.random() - 0.5) * 0.08,
        center.z + Math.sin(ang) * r
      );
      s.vel.set(
        Math.cos(ang) * (1.2 + Math.random() * 1.4),
        0.55 + Math.random() * 1.15,
        Math.sin(ang) * (1.2 + Math.random() * 1.4) - this.walkSpeed * 0.35
      );
      this.sparkleMesh.setColorAt(idx, this.sparkleColor);
    }
    if (this.sparkleMesh.instanceColor) {
      this.sparkleMesh.instanceColor.needsUpdate = true;
    }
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
    this.currentFov = this.baseFov;
    this.camera.fov = this.baseFov;
    this.camera.updateProjectionMatrix();
    for (let i = 0; i < this.sparkles.length; i++) {
      this.sparkles[i].active = false;
      this.hideSparkle(i);
    }
    this.sparkleMesh.instanceMatrix.needsUpdate = true;
    this.syncTransforms();
  }

  public resize(aspect: number): void {
    this.camera.aspect = aspect;
    // Widen FOV slightly on portrait mobile screens so sidewalk edges remain clearly visible
    this.baseFov =
      aspect < 0.85 ? GAME_CONFIG.camera.portraitFov : GAME_CONFIG.camera.fov;
    this.currentFov = this.baseFov;
    this.camera.fov = this.baseFov;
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

  public step(input: PlayerInputState, dt: number, windForceX = 0): void {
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
      // Smoothly decay Smart Pass / Splash Guard speed surges instead of snapping back on the next frame
      this.walkSpeed = Math.max(targetSpeed, this.walkSpeed - 0.85 * dt);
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
    const windTiltBias = windForceX * 0.22 * (1 - this.shrinkAmount * 0.7);
    const targetTilt = input.guard
      ? uCfg.guardTiltRad
      : THREE.MathUtils.clamp(
          input.aimX * uCfg.maxTiltRad + windTiltBias,
          -uCfg.maxTiltRad * 1.15,
          uCfg.maxTiltRad * 1.15
        );
    const targetShift = input.guard
      ? uCfg.guardLateralShift
      : input.aimX * uCfg.maxLateralShift + windForceX * 0.08 * (1 - this.shrinkAmount * 0.7);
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

    // Subtle speed-responsive dynamic FOV widening (+4.5 deg at top cruise speed)
    const speedRatio = THREE.MathUtils.clamp(
      (this.walkSpeed - pCfg.startWalkSpeed) / (pCfg.maxCruiseSpeed - pCfg.startWalkSpeed),
      0,
      1.15
    );
    const targetFov = this.baseFov + speedRatio * 4.5;
    if (Math.abs(targetFov - this.currentFov) > 0.02) {
      this.currentFov = THREE.MathUtils.lerp(
        this.currentFov,
        targetFov,
        1 - Math.exp(-5.5 * dt)
      );
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    this.updateSparkles(dt);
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

    // Slide the shaft runner ring smoothly down as the umbrella folds
    if (this.runnerRing) {
      this.runnerRing.position.y =
        this.openDropHeight - 0.14 - this.shrinkAmount * 0.24;
    }

    // Clear visual clearance cue on the umbrella rim:
    // Skin default = safe, Amber = close (smart-pass zone), Red = danger / impact
    if (this.shakeTimer > 0 || this.rimAlertLevel === 2) {
      this.rimMat.color.setHex(0xfca5a5);
      this.rimMat.emissive.setHex(0xef4444);
      this.rimMat.emissiveIntensity = 1.65;
    } else if (this.rimAlertLevel === 1) {
      this.rimMat.color.setHex(0xfde68a);
      this.rimMat.emissive.setHex(0xf59e0b);
      this.rimMat.emissiveIntensity = 1.15;
    } else {
      this.rimMat.color.setHex(this.currentSkin.rimColor);
      this.rimMat.emissive.setHex(this.currentSkin.rimEmissive);
      this.rimMat.emissiveIntensity =
        this.currentSkin.rimEmissiveIntensity + this.shrinkAmount * 0.3;
    }
  }

  private updateSparkles(dt: number): void {
    let dirty = false;
    for (let i = 0; i < this.sparkles.length; i++) {
      const s = this.sparkles[i];
      if (!s.active) continue;
      dirty = true;
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        this.hideSparkle(i);
        continue;
      }
      s.vel.y -= 6.5 * dt;
      s.pos.addScaledVector(s.vel, dt);
      const scale = Math.max(0.05, 1 - s.age / s.life) * 1.15;
      this.sparkleDummy.position.copy(s.pos);
      this.sparkleDummy.rotation.set(s.age * 8, s.age * 6, 0);
      this.sparkleDummy.scale.setScalar(scale);
      this.sparkleDummy.updateMatrix();
      this.sparkleMesh.setMatrixAt(i, this.sparkleDummy.matrix);
    }
    if (dirty) {
      this.sparkleMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private hideSparkle(index: number): void {
    this.sparkleDummy.position.set(0, -50, 0);
    this.sparkleDummy.scale.setScalar(0.0001);
    this.sparkleDummy.updateMatrix();
    this.sparkleMesh.setMatrixAt(index, this.sparkleDummy.matrix);
  }

  private buildVinylUmbrellaMesh(skin: UmbrellaSkinDef): void {
    const r = GAME_CONFIG.umbrella.openRadius;
    const domeAngle = Math.PI * 0.42;
    const topY = this.openDropHeight; // Top tip sits above canopyPivot center (y = 0 at rim level)

    // 1. Translucent vinyl canopy dome with procedural raindrop/skin texture
    const domeGeo = new THREE.SphereGeometry(r, 24, 12, 0, Math.PI * 2, 0, domeAngle);
    domeGeo.scale(1, 0.54, 1);
    // Shift geometry so the apex (originally at y = r * 0.54) sits at y = 0
    domeGeo.translate(0, -r * 0.54, 0);

    const canopyTex = createCanopyTexture(skin);
    const domeMat = new THREE.MeshStandardMaterial({
      color: skin.canopyColor,
      map: canopyTex,
      roughness: skin.canopyRoughness,
      metalness: skin.canopyMetalness,
      envMapIntensity: 1.65,
      transparent: true,
      opacity: skin.canopyOpacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const dome = new THREE.Mesh(domeGeo, domeMat);
    this.canopySkinRoot.add(dome);

    // 2. Crisp bias-tape rim ring at y = -openDropHeight
    const rimGeo = new THREE.TorusGeometry(this.openRimRadius, 0.0115, 8, 32);
    rimGeo.rotateX(Math.PI / 2);
    this.rimMat = new THREE.MeshStandardMaterial({
      color: skin.rimColor,
      emissive: skin.rimEmissive,
      emissiveIntensity: skin.rimEmissiveIntensity,
      roughness: 0.35,
    });
    const rim = new THREE.Mesh(rimGeo, this.rimMat);
    rim.position.y = -this.openDropHeight;
    this.canopySkinRoot.add(rim);

    // 3. Slender ribs fanning downward from the top apex (0, 0, 0) to the rim + inner stretcher struts
    const ribMat = new THREE.MeshStandardMaterial({
      color: skin.ribColor,
      metalness: 0.65,
      roughness: 0.28,
    });
    const ribCount = skin.ribCount;
    for (let i = 0; i < ribCount; i++) {
      const ang = (i / ribCount) * Math.PI * 2;
      const end = new THREE.Vector3(
        Math.cos(ang) * this.openRimRadius,
        -this.openDropHeight,
        Math.sin(ang) * this.openRimRadius
      );
      const len = end.length();

      const ribGeo = new THREE.CylinderGeometry(0.0036, 0.0036, len, 5);
      const rib = new THREE.Mesh(ribGeo, ribMat);
      rib.position.copy(end).multiplyScalar(0.5);
      rib.quaternion.setFromUnitVectors(
        new THREE.Vector3(0, 1, 0),
        end.clone().normalize()
      );
      this.canopySkinRoot.add(rib);

      // Inner stretcher strut from shaft runner height to mid-rib (gives authentic under-umbrella detail)
      if (i % (ribCount > 8 ? 2 : 1) === 0) {
        const strutStart = new THREE.Vector3(0, -0.16, 0);
        const strutEnd = end.clone().multiplyScalar(0.48);
        const strutVec = strutEnd.clone().sub(strutStart);
        const strutGeo = new THREE.CylinderGeometry(0.0026, 0.0026, strutVec.length(), 4);
        const strut = new THREE.Mesh(strutGeo, ribMat);
        strut.position.copy(strutStart).addScaledVector(strutVec, 0.5);
        strut.quaternion.setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          strutVec.normalize()
        );
        this.canopySkinRoot.add(strut);
      }
    }

    // 4. Center metal shaft, top ferrule, sliding runner ring & J-hook handle (outside canopyTopAnchor)
    const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.013, 0.085, 8), ribMat);
    ferrule.position.set(0, topY + 0.04, 0);
    this.shaftGroup.add(ferrule);

    const shaftGeo = new THREE.CylinderGeometry(0.007, 0.007, 0.86, 8);
    const shaft = new THREE.Mesh(shaftGeo, ribMat);
    shaft.position.set(0, topY - 0.43, 0);
    this.shaftGroup.add(shaft);

    // Runner ring slides vertically when folding
    this.runnerRing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.014, 0.014, 0.035, 10),
      ribMat
    );
    this.runnerRing.position.set(0, topY - 0.14, 0);
    this.shaftGroup.add(this.runnerRing);

    const gripMat = new THREE.MeshStandardMaterial({
      color: skin.handleColor,
      roughness: 0.45,
      metalness: 0.1,
    });
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.13, 8), gripMat);
    grip.position.set(0, topY - 0.86, 0);
    this.shaftGroup.add(grip);

    // Curved J-hook handle bottom
    const hook = new THREE.Mesh(
      new THREE.TorusGeometry(0.042, 0.013, 8, 14, Math.PI),
      gripMat
    );
    hook.rotation.z = Math.PI;
    hook.position.set(0.042, topY - 0.925, 0);
    this.shaftGroup.add(hook);
  }
}
