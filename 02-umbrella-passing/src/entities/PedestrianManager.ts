import * as THREE from 'three';
import { GAME_CONFIG } from '../config';
import { UmbrellaCollider } from '../player/PlayerUmbrella';

export interface PedestrianPassEvent {
  type: 'hit' | 'smart';
  pedestrianX: number;
  clearance: number;
}

interface PedestrianEntity {
  root: THREE.Group;
  umbrellaPivot: THREE.Group;
  x: number;
  z: number;
  walkSpeed: number;
  umbrellaRadius: number;
  umbrellaHeight: number;
  tiltRad: number;
  bobPhase: number;
  hasHit: boolean;
  resolvedPass: boolean;
  minClearance: number;
  bumpRecoil: number;
}

const UMBRELLA_PALETTE = [
  0x1d4ed8, // Deep commuter blue
  0x991b1b, // Burgundy
  0x0f766e, // Teal
  0x475569, // Slate charcoal
  0xcbd5e1, // Translucent vinyl
];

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
 * Phase 1 PedestrianManager:
 * Spawns standard oncoming commuters carrying umbrellas along the 2.4m sidewalk,
 * and evaluates 3D disc-vs-disc umbrella bumps and "Smart!" near-miss passes.
 */
export class PedestrianManager {
  public readonly group = new THREE.Group();

  private readonly pedestrians: PedestrianEntity[] = [];
  private spawnTimer = 0.9;
  private lastSpawnSide = 1;

  private readonly pedCollider: UmbrellaCollider = {
    center: new THREE.Vector3(),
    normal: new THREE.Vector3(0, 1, 0),
    radius: GAME_CONFIG.pedestrians.standardUmbrellaRadius,
    height: GAME_CONFIG.pedestrians.standardUmbrellaHeight,
  };
  private readonly tempQuat = new THREE.Quaternion();

  public reset(): void {
    for (const p of this.pedestrians) {
      this.group.remove(p.root);
    }
    this.pedestrians.length = 0;
    this.spawnTimer = 0.85;
  }

  public step(
    playerZ: number,
    playerCollider: UmbrellaCollider,
    dt: number,
    allowSpawn: boolean
  ): PedestrianPassEvent[] {
    const cfg = GAME_CONFIG.pedestrians;
    const colCfg = GAME_CONFIG.collision;
    const events: PedestrianPassEvent[] = [];

    // 1. Auto-spawn oncoming standard commuters ahead of player
    if (allowSpawn) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnStandardPedestrian(playerZ - cfg.spawnDistanceAhead);
        this.spawnTimer = THREE.MathUtils.lerp(
          cfg.spawnIntervalMin,
          cfg.spawnIntervalMax,
          Math.random()
        );
      }
    }

    // 2. Update movement & 3D umbrella collision / smart-pass checks
    for (let i = this.pedestrians.length - 1; i >= 0; i--) {
      const p = this.pedestrians[i];
      p.z += p.walkSpeed * dt;
      p.bobPhase += p.walkSpeed * dt * 2.1 * Math.PI * 2;
      p.bumpRecoil *= Math.exp(-9 * dt);

      const bobY = Math.sin(p.bobPhase) * 0.025;
      p.root.position.set(p.x, bobY, p.z);
      p.umbrellaPivot.rotation.z = -(p.tiltRad + p.bumpRecoil);
      p.umbrellaPivot.rotation.x = Math.abs(p.bumpRecoil) * 0.5;

      // Broad-phase Z check before exact 3D disc-disc distance
      const dz = Math.abs(p.z - playerZ);
      if (dz < 2.2) {
        p.umbrellaPivot.updateMatrixWorld(true);
        p.umbrellaPivot.getWorldPosition(this.pedCollider.center);
        p.umbrellaPivot.getWorldQuaternion(this.tempQuat);
        this.pedCollider.normal.set(0, 1, 0).applyQuaternion(this.tempQuat).normalize();
        this.pedCollider.radius = p.umbrellaRadius;
        this.pedCollider.height = this.pedCollider.center.y;

        const dist = computeUmbrellaDiscDistance(playerCollider, this.pedCollider);
        if (dist < p.minClearance) {
          p.minClearance = dist;
        }

        if (!p.hasHit && dist < colCfg.hitMargin) {
          p.hasHit = true;
          p.resolvedPass = true;
          p.bumpRecoil = (p.x >= playerCollider.center.x ? 1 : -1) * 0.35;
          events.push({
            type: 'hit',
            pedestrianX: p.x,
            clearance: dist,
          });
        }
      }

      // Evaluate "Smart!" near-miss once pedestrian cleanly passes behind player
      if (!p.resolvedPass && p.z > playerZ + 0.65) {
        p.resolvedPass = true;
        if (!p.hasHit && p.minClearance <= colCfg.smartPassMargin) {
          events.push({
            type: 'smart',
            pedestrianX: p.x,
            clearance: p.minClearance,
          });
        }
      }

      // Despawn once safely behind camera
      if (p.z > playerZ + cfg.despawnDistanceBehind) {
        this.group.remove(p.root);
        this.pedestrians.splice(i, 1);
      }
    }

    return events;
  }

  private spawnStandardPedestrian(spawnZ: number): void {
    const cfg = GAME_CONFIG.pedestrians;
    // Alternate/vary lane position across the 2.4m sidewalk so player actively weaves & tilts
    const roll = Math.random();
    let laneX: number;
    if (roll < 0.3) {
      laneX = (Math.random() - 0.5) * 0.35; // Center
    } else {
      this.lastSpawnSide = Math.random() < 0.65 ? -this.lastSpawnSide : this.lastSpawnSide;
      laneX = this.lastSpawnSide * (0.35 + Math.random() * 0.42);
    }

    const radius = cfg.standardUmbrellaRadius;
    const height = cfg.standardUmbrellaHeight + (Math.random() - 0.5) * 0.1;
    const umbrellaColor =
      UMBRELLA_PALETTE[Math.floor(Math.random() * UMBRELLA_PALETTE.length)];
    const coatColor = COAT_PALETTE[Math.floor(Math.random() * COAT_PALETTE.length)];

    const { root, umbrellaPivot } = this.createPedestrianMesh(
      radius,
      height,
      umbrellaColor,
      coatColor
    );
    root.position.set(laneX, 0, spawnZ);
    this.group.add(root);

    this.pedestrians.push({
      root,
      umbrellaPivot,
      x: laneX,
      z: spawnZ,
      walkSpeed: cfg.standardWalkSpeed + (Math.random() - 0.5) * 0.25,
      umbrellaRadius: radius,
      umbrellaHeight: height,
      tiltRad: (Math.random() - 0.5) * 0.14,
      bobPhase: Math.random() * Math.PI * 2,
      hasHit: false,
      resolvedPass: false,
      minClearance: Infinity,
      bumpRecoil: 0,
    });
  }

  private createPedestrianMesh(
    umbrellaRadius: number,
    umbrellaHeight: number,
    umbrellaColor: number,
    coatColor: number
  ): { root: THREE.Group; umbrellaPivot: THREE.Group } {
    const root = new THREE.Group();

    const coatMat = new THREE.MeshStandardMaterial({
      color: coatColor,
      roughness: 0.82,
    });
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xd6bfa9,
      roughness: 0.75,
    });

    // Minimalist trench-coat silhouette
    const bodyHeight = Math.max(1.05, umbrellaHeight - 0.62);
    const coat = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.28, bodyHeight, 10),
      coatMat
    );
    coat.position.y = bodyHeight * 0.5 + 0.12;
    root.add(coat);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), headMat);
    head.position.y = bodyHeight + 0.24;
    root.add(head);

    // Umbrella pivot at canopy center height
    const umbrellaPivot = new THREE.Group();
    umbrellaPivot.position.set(0, umbrellaHeight, 0);
    root.add(umbrellaPivot);

    const isVinyl = umbrellaColor === 0xcbd5e1;
    const domeGeo = new THREE.SphereGeometry(
      umbrellaRadius,
      14,
      8,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.44
    );
    domeGeo.scale(1, 0.54, 1);
    const domeMat = new THREE.MeshStandardMaterial({
      color: umbrellaColor,
      roughness: isVinyl ? 0.2 : 0.65,
      transparent: isVinyl,
      opacity: isVinyl ? 0.55 : 1.0,
      side: THREE.DoubleSide,
    });
    const dome = new THREE.Mesh(domeGeo, domeMat);
    dome.position.y = -umbrellaRadius * 0.12;
    umbrellaPivot.add(dome);

    // Crisp rim ring so oncoming umbrella clearance is easy to read
    const rimRadius = umbrellaRadius * Math.sin(Math.PI * 0.44);
    const rimY = umbrellaRadius * 0.54 * Math.cos(Math.PI * 0.44) - umbrellaRadius * 0.12;
    const rimGeo = new THREE.TorusGeometry(rimRadius, 0.012, 6, 20);
    rimGeo.rotateX(Math.PI / 2);
    const rimMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.45,
    });
    const rim = new THREE.Mesh(rimGeo, rimMat);
    rim.position.y = rimY;
    umbrellaPivot.add(rim);

    // Shaft
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, 0.65, 6),
      rimMat
    );
    shaft.position.y = -0.22;
    umbrellaPivot.add(shaft);

    return { root, umbrellaPivot };
  }
}
