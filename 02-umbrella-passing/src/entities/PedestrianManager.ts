import * as THREE from 'three';
import { GAME_CONFIG } from '../config';
import { disposeObject3D } from '../core/Dispose';
import { UmbrellaCollider } from '../player/PlayerUmbrella';

export type PedestrianType = 'standard' | 'tall' | 'short' | 'phone' | 'pair';

export interface PedestrianPassEvent {
  type: 'umbrella_hit' | 'body_hit' | 'smart' | 'mirror_start' | 'mirror_dodge';
  pedestrianType: PedestrianType;
  pedestrianX: number;
  clearance: number;
}

export interface ApproachingPedestrianCue {
  /** Which screen edge rail(s) to display on */
  side: 'left' | 'right' | 'both';
  /** 0 = far (26m ahead), 1 = arriving right beside player */
  progress: number;
  kind: PedestrianType;
  urgent: boolean;
}

export interface PedestrianStepOutput {
  events: PedestrianPassEvent[];
  /** Closest umbrella clearance ahead right now (for real-time rim warning highlight) */
  nearestUmbrellaClearance: number;
  /** Approaching pedestrians ahead for rhythm-game edge lane indicators */
  approaching: ApproachingPedestrianCue[];
}

interface PedestrianEntity {
  kind: PedestrianType;
  root: THREE.Group;
  umbrellaPivot: THREE.Group;
  leftLeg: THREE.Mesh;
  rightLeg: THREE.Mesh;
  baseX: number;
  targetX: number;
  x: number;
  z: number;
  walkSpeed: number;
  umbrellaRadius: number;
  umbrellaHeight: number;
  baseTiltRad: number;
  forwardPitchRad: number;
  swayAmp: number;
  swayFreq: number;
  swayPhase: number;
  bobPhase: number;
  hasHit: boolean;
  resolvedPass: boolean;
  minClearance: number;
  bumpRecoil: number;
  /** Cooperative dodging & awkward mirror-step ("お見合い") state */
  dodgeState: 'none' | 'yielding' | 'mirror';
  pairYieldTargetX: number | null;
}

const STANDARD_UMBRELLA_COLORS = [0x1d4ed8, 0x991b1b, 0x0f766e, 0x475569, 0xcbd5e1];
const COAT_PALETTE = [0x1e293b, 0x27272a, 0x334155, 0x292524];

const _v = new THREE.Vector3();
const _vPlane = new THREE.Vector3();
const _pA = new THREE.Vector3();
const _pB = new THREE.Vector3();

function projectOntoDisc(
  point: THREE.Vector3,
  disc: UmbrellaCollider,
  target: THREE.Vector3
): THREE.Vector3 {
  _v.subVectors(point, disc.center);
  const normalComp = _v.dot(disc.normal);
  _vPlane.copy(_v).addScaledVector(disc.normal, -normalComp);

  const radialLenSq = _vPlane.lengthSq();
  if (radialLenSq > disc.radius * disc.radius) {
    _vPlane.multiplyScalar(disc.radius / Math.sqrt(radialLenSq));
  }
  return target.copy(disc.center).add(_vPlane);
}

/**
 * Computes minimum 3D Euclidean distance between two tilted circular umbrella discs
 * via alternating projections (3 iterations give sub-millimeter accuracy).
 */
export function computeUmbrellaDiscDistance(
  a: UmbrellaCollider,
  b: UmbrellaCollider
): number {
  _pA.copy(a.center);
  _pB.copy(b.center);

  for (let i = 0; i < 3; i++) {
    projectOntoDisc(_pA, b, _pB);
    projectOntoDisc(_pB, a, _pA);
  }
  return _pA.distanceTo(_pB);
}

/**
 * Phase 2 PedestrianManager:
 * - 5 distinct readable pedestrian archetypes (standard, tall, short/yellow, phone-sway, pair)
 * - Distance-based wave difficulty scaling
 * - Minimum-clearance & Z-spacing fairness guard so no wave ever creates an unavoidable wall
 */
export class PedestrianManager {
  public readonly group = new THREE.Group();

  private readonly pedestrians: PedestrianEntity[] = [];
  private spawnTimer = 0.9;
  private lastSpawnSide = 1;
  private lastSpawnZ = Infinity;
  private lastWasPair = false;
  private elapsedTime = 0;

  private readonly pedCollider: UmbrellaCollider = {
    center: new THREE.Vector3(),
    normal: new THREE.Vector3(0, 1, 0),
    radius: 0.54,
    height: 1.94,
  };
  private readonly tempQuat = new THREE.Quaternion();

  public reset(): void {
    for (const p of this.pedestrians) {
      this.group.remove(p.root);
      disposeObject3D(p.root);
    }
    this.pedestrians.length = 0;
    this.spawnTimer = 0.9;
    this.lastSpawnSide = 1;
    this.lastSpawnZ = Infinity;
    this.lastWasPair = false;
    this.elapsedTime = 0;
  }

  public dispose(): void {
    this.reset();
  }

  public step(
    playerX: number,
    playerLateralVel: number,
    playerZ: number,
    playerDistance: number,
    playerCollider: UmbrellaCollider,
    dt: number,
    allowSpawn: boolean,
    spawnRateMultiplier = 1.0
  ): PedestrianStepOutput {
    const cfg = GAME_CONFIG.pedestrians;
    const colCfg = GAME_CONFIG.collision;
    const events: PedestrianPassEvent[] = [];
    const approaching: ApproachingPedestrianCue[] = [];
    let nearestUmbrellaClearance = Infinity;
    this.elapsedTime += dt;

    // 1. Wave-paced spawning with guaranteed Z clearance
    if (allowSpawn) {
      this.spawnTimer -= dt;
      const candidateZ = playerZ - cfg.spawnDistanceAhead;
      const requiredZGap = this.lastWasPair ? cfg.pairExtraZSpacing : cfg.minSafeZSpacing;
      const hasEnoughZRoom = Math.abs(this.lastSpawnZ - candidateZ) >= requiredZGap;

      if (this.spawnTimer <= 0 && hasEnoughZRoom) {
        this.spawnWaveEntity(candidateZ, playerDistance);
        const wave = this.getWaveForDistance(playerDistance);
        const baseInterval = THREE.MathUtils.lerp(
          wave.intervalMin,
          wave.intervalMax,
          Math.random()
        );
        this.spawnTimer = Math.max(0.75, baseInterval / Math.max(0.5, spawnRateMultiplier));
      }
    }

    // 2. Update pedestrian movement & evaluate 3D umbrella collision / smart pass
    for (let i = this.pedestrians.length - 1; i >= 0; i--) {
      const p = this.pedestrians[i];
      p.z += p.walkSpeed * dt;
      p.bobPhase += p.walkSpeed * dt * 2.1 * Math.PI * 2;
      p.bumpRecoil *= Math.exp(-9 * dt);

      // Cooperative yield / awkward mirror-step ("お見合い") when approaching player
      const distAhead = playerZ - p.z; // Positive while pedestrian is in front of player
      if (p.kind === 'pair' && p.pairYieldTargetX !== null && distAhead > 0 && distAhead < 10.5) {
        // Inner person of a pair notices the hurrying player and tucks behind their partner
        p.targetX = p.pairYieldTargetX;
        p.dodgeState = 'yielding';
      } else if (
        p.dodgeState === 'none' &&
        p.kind !== 'phone' &&
        p.kind !== 'pair' &&
        distAhead > 4.6 &&
        distAhead < 8.4 &&
        Math.abs(p.x - playerX) < 0.72
      ) {
        const playerMovingSide = Math.abs(playerLateralVel) > 0.35;
        const playerDir = Math.sign(playerLateralVel);

        // ~35% chance of awkward mirror-step ("お見合い": both dodge the same way!)
        if (playerMovingSide && Math.random() < 0.35) {
          p.dodgeState = 'mirror';
          p.targetX = THREE.MathUtils.clamp(p.x + playerDir * 0.44, -0.82, 0.82);
          events.push({
            type: 'mirror_start',
            pedestrianType: p.kind,
            pedestrianX: p.x,
            clearance: distAhead,
          });
        } else {
          // Helpful pedestrian steps politely toward the wider opposite side
          p.dodgeState = 'yielding';
          const yieldDir = p.x >= playerX ? 1 : -1;
          p.targetX = THREE.MathUtils.clamp(p.x + yieldDir * 0.42, -0.84, 0.84);
        }
      }

      // Phone-walker sinusoidal sway vs smooth lateral yield / mirror step
      if (p.swayAmp > 0) {
        const rawX = p.baseX + Math.sin(this.elapsedTime * p.swayFreq + p.swayPhase) * p.swayAmp;
        p.x = THREE.MathUtils.clamp(rawX, -0.78, 0.78);
      } else {
        const lateralRate = p.dodgeState === 'mirror' ? 6.5 : 4.2;
        p.x = THREE.MathUtils.lerp(p.x, p.targetX, 1 - Math.exp(-lateralRate * dt));
      }

      const bobY = Math.sin(p.bobPhase) * 0.024;
      p.root.position.set(p.x, bobY, p.z);
      // Natural alternating walking leg stride
      const legSwing = Math.sin(p.bobPhase * 0.5) * 0.42;
      p.leftLeg.rotation.x = legSwing;
      p.rightLeg.rotation.x = -legSwing;
      p.umbrellaPivot.rotation.z = -(p.baseTiltRad + p.bumpRecoil);
      p.umbrellaPivot.rotation.x = p.forwardPitchRad + Math.abs(p.bumpRecoil) * 0.5;

      // Collect rhythm-game edge cue for oncoming pedestrians within 0.25m..26m ahead
      if (!p.resolvedPass && distAhead > 0.25 && distAhead < 26) {
        const progress = THREE.MathUtils.clamp(1 - (distAhead - 0.5) / 25.5, 0, 1);
        const side: 'left' | 'right' | 'both' =
          Math.abs(p.x) < 0.16 ? 'both' : p.x < 0 ? 'left' : 'right';
        approaching.push({
          side,
          progress,
          kind: p.kind,
          urgent: progress >= 0.72,
        });
      }

      const dz = Math.abs(p.z - playerZ);
      if (dz < 2.8) {
        p.umbrellaPivot.updateMatrixWorld(true);
        p.umbrellaPivot.getWorldPosition(this.pedCollider.center);
        p.umbrellaPivot.getWorldQuaternion(this.tempQuat);
        this.pedCollider.normal.set(0, 1, 0).applyQuaternion(this.tempQuat).normalize();
        this.pedCollider.radius = p.umbrellaRadius;
        this.pedCollider.height = this.pedCollider.center.y;

        const umbDist = computeUmbrellaDiscDistance(playerCollider, this.pedCollider);
        if (umbDist < p.minClearance) {
          p.minClearance = umbDist;
        }
        if (p.z <= playerZ + 0.3 && umbDist < nearestUmbrellaClearance) {
          nearestUmbrellaClearance = umbDist;
        }

        // Check direct body-to-body collision first (clearly distinguished from umbrella bump)
        const bodyDist = Math.hypot(p.x - playerX, p.z - playerZ);
        if (!p.hasHit && bodyDist < colCfg.bodyHitRadius) {
          p.hasHit = true;
          p.resolvedPass = true;
          p.bumpRecoil = (p.x >= playerX ? 1 : -1) * 0.45;
          events.push({
            type: 'body_hit',
            pedestrianType: p.kind,
            pedestrianX: p.x,
            clearance: bodyDist,
          });
        } else if (!p.hasHit && umbDist < colCfg.umbrellaHitMargin) {
          p.hasHit = true;
          p.resolvedPass = true;
          p.bumpRecoil = (p.x >= playerCollider.center.x ? 1 : -1) * 0.38;
          events.push({
            type: 'umbrella_hit',
            pedestrianType: p.kind,
            pedestrianX: p.x,
            clearance: umbDist,
          });
        }
      }

      if (!p.resolvedPass && p.z > playerZ + 0.65) {
        p.resolvedPass = true;
        if (!p.hasHit && p.dodgeState === 'mirror') {
          events.push({
            type: 'mirror_dodge',
            pedestrianType: p.kind,
            pedestrianX: p.x,
            clearance: p.minClearance,
          });
        } else if (!p.hasHit && p.minClearance <= colCfg.smartPassMargin) {
          events.push({
            type: 'smart',
            pedestrianType: p.kind,
            pedestrianX: p.x,
            clearance: p.minClearance,
          });
        }
      }

      if (p.z > playerZ + cfg.despawnDistanceBehind) {
        this.group.remove(p.root);
        disposeObject3D(p.root);
        this.pedestrians.splice(i, 1);
      }
    }

    return { events, nearestUmbrellaClearance, approaching };
  }

  private getWaveForDistance(distance: number): { intervalMin: number; intervalMax: number } {
    for (const w of GAME_CONFIG.pedestrians.waves) {
      if (distance <= w.untilDistance) return w;
    }
    return GAME_CONFIG.pedestrians.waves[GAME_CONFIG.pedestrians.waves.length - 1];
  }

  private pickTypeForDistance(distance: number): PedestrianType {
    const r = Math.random();
    if (distance < 70) {
      // Early wave: teach standard, short (raise umbrella), and tall (lower umbrella)
      if (r < 0.48) return 'standard';
      if (r < 0.75) return 'short';
      return 'tall';
    }
    if (distance < 175) {
      // Mid wave: introduce swaying phone-walkers and occasional pairs
      if (r < 0.28) return 'standard';
      if (r < 0.48) return 'tall';
      if (r < 0.68) return 'short';
      if (r < 0.88) return 'phone';
      return 'pair';
    }
    // Final stretch: rich mix with phone-walkers and pairs
    if (r < 0.18) return 'standard';
    if (r < 0.36) return 'tall';
    if (r < 0.54) return 'short';
    if (r < 0.76) return 'phone';
    return 'pair';
  }

  private spawnWaveEntity(spawnZ: number, playerDistance: number): void {
    let kind = this.pickTypeForDistance(playerDistance);
    // Never spawn two pairs back-to-back
    if (kind === 'pair' && this.lastWasPair) {
      kind = 'standard';
    }

    this.lastSpawnZ = spawnZ;
    this.lastWasPair = kind === 'pair';

    if (kind === 'pair') {
      this.spawnPairPedestrians(spawnZ);
      return;
    }

    const typesCfg = GAME_CONFIG.pedestrians.types;
    this.lastSpawnSide = Math.random() < 0.68 ? -this.lastSpawnSide : this.lastSpawnSide;

    let laneX = this.lastSpawnSide * (0.34 + Math.random() * 0.42);
    if (kind === 'phone') {
      // Phone-walker starts near center so sway stays inside sidewalk
      laneX = (Math.random() - 0.5) * 0.5;
    } else if (Math.random() < 0.22) {
      laneX = (Math.random() - 0.5) * 0.26;
    }

    if (kind === 'standard') {
      const c = typesCfg.standard;
      this.addSinglePedestrian({
        kind,
        x: laneX,
        z: spawnZ,
        walkSpeed: c.walkSpeed + (Math.random() - 0.5) * 0.2,
        radius: c.radius,
        height: c.height + (Math.random() - 0.5) * 0.08,
        umbrellaColor:
          STANDARD_UMBRELLA_COLORS[Math.floor(Math.random() * STANDARD_UMBRELLA_COLORS.length)],
        coatColor: COAT_PALETTE[Math.floor(Math.random() * COAT_PALETTE.length)],
        tiltRad: (Math.random() - 0.5) * 0.12,
        forwardPitchRad: 0,
        swayAmp: 0,
        swayFreq: 0,
        hasGlowingPhone: false,
      });
    } else if (kind === 'tall') {
      const c = typesCfg.tall;
      this.addSinglePedestrian({
        kind,
        x: laneX,
        z: spawnZ,
        walkSpeed: c.walkSpeed,
        radius: c.radius,
        height: c.height,
        umbrellaColor: 0x0f172a, // Large black executive umbrella
        coatColor: 0x111827,
        tiltRad: (Math.random() - 0.5) * 0.08,
        forwardPitchRad: 0,
        swayAmp: 0,
        swayFreq: 0,
        hasGlowingPhone: false,
      });
    } else if (kind === 'short') {
      const c = typesCfg.short;
      this.addSinglePedestrian({
        kind,
        x: laneX,
        z: spawnZ,
        walkSpeed: c.walkSpeed,
        radius: c.radius,
        height: c.height,
        umbrellaColor: 0xfacc15, // Bright yellow child's umbrella (instantly readable!)
        coatColor: 0xeab308,
        tiltRad: (Math.random() - 0.5) * 0.12,
        forwardPitchRad: 0,
        swayAmp: 0,
        swayFreq: 0,
        hasGlowingPhone: false,
      });
    } else {
      // 'phone' walker
      const c = typesCfg.phone;
      this.addSinglePedestrian({
        kind: 'phone',
        x: laneX,
        z: spawnZ,
        walkSpeed: c.walkSpeed,
        radius: c.radius,
        height: c.height,
        umbrellaColor: 0x7c3aed, // Distinct violet umbrella
        coatColor: 0x312e81,
        tiltRad: 0,
        forwardPitchRad: 0.24, // Tilted slightly forward while staring down at phone
        swayAmp: c.swayAmp,
        swayFreq: c.swayFreq,
        hasGlowingPhone: true,
      });
    }
  }

  /**
   * Spawns two side-by-side pedestrians occupying one side + center of the 2.4m sidewalk,
   * ALWAYS leaving a guaranteed >= 0.85m passable edge lane for a shrunk + tilted player umbrella.
   */
  private spawnPairPedestrians(spawnZ: number): void {
    const c = GAME_CONFIG.pedestrians.types.pair;
    // Occupy left+center or right+center; the inner person will politely tuck behind
    // their partner when the player gets close so there is always a fair, readable lane!
    const occupyLeft = Math.random() < 0.5;
    const outerX = occupyLeft ? -0.8 : 0.8;
    const innerX = occupyLeft ? outerX + c.pairGap : outerX - c.pairGap;
    const tuckedX = occupyLeft ? -0.62 : 0.62;

    const colors = [0xec4899, 0x3b82f6];
    [
      { x: outerX, zOff: 0, yieldTo: null as number | null },
      { x: innerX, zOff: -0.95, yieldTo: tuckedX },
    ].forEach((slot, idx) => {
      this.addSinglePedestrian({
        kind: 'pair',
        x: slot.x,
        z: spawnZ + slot.zOff,
        walkSpeed: c.walkSpeed,
        radius: c.radius,
        height: c.height + (idx === 1 ? -0.05 : 0.04),
        umbrellaColor: colors[idx],
        coatColor: COAT_PALETTE[idx % COAT_PALETTE.length],
        tiltRad: 0,
        forwardPitchRad: 0,
        swayAmp: 0,
        swayFreq: 0,
        hasGlowingPhone: false,
        pairYieldTargetX: slot.yieldTo,
      });
    });
  }

  private addSinglePedestrian(opts: {
    kind: PedestrianType;
    x: number;
    z: number;
    walkSpeed: number;
    radius: number;
    height: number;
    umbrellaColor: number;
    coatColor: number;
    tiltRad: number;
    forwardPitchRad: number;
    swayAmp: number;
    swayFreq: number;
    hasGlowingPhone: boolean;
    pairYieldTargetX?: number | null;
  }): void {
    const { root, umbrellaPivot, leftLeg, rightLeg } = this.createPedestrianMesh(
      opts.radius,
      opts.height,
      opts.umbrellaColor,
      opts.coatColor,
      opts.kind,
      opts.hasGlowingPhone
    );
    root.position.set(opts.x, 0, opts.z);
    this.group.add(root);

    this.pedestrians.push({
      kind: opts.kind,
      root,
      umbrellaPivot,
      leftLeg,
      rightLeg,
      baseX: opts.x,
      targetX: opts.x,
      x: opts.x,
      z: opts.z,
      walkSpeed: opts.walkSpeed,
      umbrellaRadius: opts.radius,
      umbrellaHeight: opts.height,
      baseTiltRad: opts.tiltRad,
      forwardPitchRad: opts.forwardPitchRad,
      swayAmp: opts.swayAmp,
      swayFreq: opts.swayFreq,
      swayPhase: Math.random() * Math.PI * 2,
      bobPhase: Math.random() * Math.PI * 2,
      hasHit: false,
      resolvedPass: false,
      minClearance: Infinity,
      bumpRecoil: 0,
      dodgeState: 'none',
      pairYieldTargetX: opts.pairYieldTargetX ?? null,
    });
  }

  private createPedestrianMesh(
    umbrellaRadius: number,
    umbrellaHeight: number,
    umbrellaColor: number,
    coatColor: number,
    kind: PedestrianType,
    hasGlowingPhone: boolean
  ): {
    root: THREE.Group;
    umbrellaPivot: THREE.Group;
    leftLeg: THREE.Mesh;
    rightLeg: THREE.Mesh;
  } {
    const root = new THREE.Group();

    const coatMat = new THREE.MeshStandardMaterial({
      color: coatColor,
      roughness: kind === 'short' ? 0.35 : 0.78,
      metalness: kind === 'short' ? 0.08 : 0.05,
    });
    const pantsMat = new THREE.MeshStandardMaterial({
      color: kind === 'short' ? 0x1e3a8a : 0x0f172a,
      roughness: 0.85,
    });
    const headMat = new THREE.MeshStandardMaterial({
      color: hasGlowingPhone ? 0xc7d8e8 : 0xd6bfa9,
      emissive: hasGlowingPhone ? 0x38bdf8 : 0x000000,
      emissiveIntensity: hasGlowingPhone ? 0.25 : 0,
      roughness: 0.72,
    });
    const hairMat = new THREE.MeshStandardMaterial({
      color: kind === 'short' ? 0xeab308 : 0x18181b,
      roughness: kind === 'short' ? 0.4 : 0.85,
    });

    const isChild = kind === 'short';
    const legHeight = isChild ? 0.38 : kind === 'tall' ? 0.62 : 0.52;
    const torsoHeight = Math.max(0.45, umbrellaHeight - legHeight - (isChild ? 0.42 : 0.54));
    const topR = isChild ? 0.14 : kind === 'tall' ? 0.21 : 0.18;
    const botR = isChild ? 0.22 : kind === 'tall' ? 0.29 : 0.25;

    // Articulated walking legs (pivoted at hip height)
    const legGeo = new THREE.CylinderGeometry(
      isChild ? 0.048 : 0.062,
      isChild ? 0.042 : 0.052,
      legHeight,
      7
    );
    legGeo.translate(0, -legHeight * 0.5, 0);
    const hipSpacing = isChild ? 0.075 : 0.105;
    const leftLeg = new THREE.Mesh(legGeo, pantsMat);
    leftLeg.position.set(-hipSpacing, legHeight, 0);
    const rightLeg = new THREE.Mesh(legGeo, pantsMat);
    rightLeg.position.set(hipSpacing, legHeight, 0);
    root.add(leftLeg, rightLeg);

    // Coat / Raincoat torso
    const coat = new THREE.Mesh(
      new THREE.CylinderGeometry(topR, botR, torsoHeight, 12),
      coatMat
    );
    coat.position.y = legHeight + torsoHeight * 0.5 - 0.06;
    root.add(coat);

    // Shoulders & umbrella-holding arm
    const shoulderY = legHeight + torsoHeight - 0.12;
    const armGeo = new THREE.CylinderGeometry(0.038, 0.032, 0.38, 6);
    const holdArm = new THREE.Mesh(armGeo, coatMat);
    holdArm.position.set(topR + 0.02, shoulderY + 0.04, 0.12);
    holdArm.rotation.x = -0.65;
    holdArm.rotation.z = 0.25;
    root.add(holdArm);

    // Archetype visual accessories for instant silhouette readability
    if (kind === 'tall') {
      // Leather executive briefcase
      const bag = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, 0.28, 0.38),
        new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.45, metalness: 0.2 })
      );
      bag.position.set(-botR - 0.04, legHeight + 0.02, 0.02);
      root.add(bag);
    } else if (kind === 'short') {
      // Cute red randoseru / backpack visible from angles
      const pack = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.26, 0.12),
        new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.42 })
      );
      pack.position.set(0, legHeight + torsoHeight * 0.55, -topR - 0.04);
      root.add(pack);
    }

    // Head + hair cap (or raincoat hood for child)
    const headRadius = isChild ? 0.115 : 0.13;
    const headY = legHeight + torsoHeight + 0.08;
    const head = new THREE.Mesh(new THREE.SphereGeometry(headRadius, 12, 10), headMat);
    head.position.y = headY;
    root.add(head);

    const hairGeo = new THREE.SphereGeometry(
      headRadius * 1.07,
      10,
      8,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.58
    );
    const hair = new THREE.Mesh(hairGeo, hairMat);
    hair.position.set(0, headY + 0.01, -0.015);
    hair.rotation.x = -0.2;
    root.add(hair);

    // Glowing phone screen cue in front of chest for phone-walkers
    if (hasGlowingPhone) {
      const phone = new THREE.Mesh(
        new THREE.BoxGeometry(0.11, 0.18, 0.02),
        new THREE.MeshStandardMaterial({
          color: 0xe0f2fe,
          emissive: 0x38bdf8,
          emissiveIntensity: 2.2,
        })
      );
      phone.position.set(0, shoulderY - 0.08, 0.29);
      phone.rotation.x = -0.5;
      root.add(phone);
    }

    // Umbrella pivot at canopy center height
    const umbrellaPivot = new THREE.Group();
    umbrellaPivot.position.set(0, umbrellaHeight, 0);
    root.add(umbrellaPivot);

    const isVinyl = umbrellaColor === 0xcbd5e1;
    const domeGeo = new THREE.SphereGeometry(
      umbrellaRadius,
      16,
      9,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.44
    );
    domeGeo.scale(1, 0.54, 1);
    const domeMat = new THREE.MeshStandardMaterial({
      color: umbrellaColor,
      roughness: isVinyl ? 0.18 : 0.58,
      metalness: isVinyl ? 0.15 : 0.05,
      transparent: isVinyl,
      opacity: isVinyl ? 0.55 : 1.0,
      side: THREE.DoubleSide,
    });
    const dome = new THREE.Mesh(domeGeo, domeMat);
    dome.position.y = -umbrellaRadius * 0.12;
    umbrellaPivot.add(dome);

    const rimRadius = umbrellaRadius * Math.sin(Math.PI * 0.44);
    const rimY = umbrellaRadius * 0.54 * Math.cos(Math.PI * 0.44) - umbrellaRadius * 0.12;
    const rimGeo = new THREE.TorusGeometry(rimRadius, 0.013, 6, 22);
    rimGeo.rotateX(Math.PI / 2);
    const rimMat = new THREE.MeshStandardMaterial({
      color: kind === 'tall' ? 0x94a3b8 : 0xf1f5f9,
      roughness: 0.42,
      metalness: 0.25,
    });
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.position.y = rimY;
    umbrellaPivot.add(rim);

    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.65, 6),
      rimMat
    );
    shaft.position.y = -0.22;
    umbrellaPivot.add(shaft);

    return { root, umbrellaPivot, leftLeg, rightLeg };
  }
}
