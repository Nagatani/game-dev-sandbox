import * as THREE from 'three';
import { GAME_CONFIG } from '../config';
import { disposeObject3D } from '../core/Dispose';
import { PlayerUmbrella } from '../player/PlayerUmbrella';

export interface ApproachingCarCue {
  /** 0 = far (48m ahead), 1 = splash moment beside player */
  progress: number;
  urgent: boolean;
}

export interface TrafficStepResult {
  /** True while an oncoming car is approaching within splash warning range */
  warningActive: boolean;
  /** 0..1 proximity urgency for HUD warning pulse */
  warningUrgency: number;
  /** Fired once when the car passes through the roadside puddle next to the player */
  splashEvent: 'guard' | 'soaked' | null;
  /** Wetness penalty applied when splashEvent === 'soaked' */
  wetnessDelta: number;
  /** Approaching cars for prominent right-edge rhythm-game warning lane */
  approachingCars: ApproachingCarCue[];
}

interface PassingCar {
  mesh: THREE.Group;
  z: number;
  speed: number;
  splashed: boolean;
}

interface SplashDrop {
  active: boolean;
  age: number;
  life: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
}

const MAX_SPLASH_DROPS = 54;

function createHeadlightHaloMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        float d = length(vUv - vec2(0.5)) * 2.0;
        float glow = smoothstep(1.0, 0.0, d);
        glow = glow * glow;
        vec3 col = mix(vec3(1.0, 0.82, 0.45), vec3(1.0, 0.98, 0.88), glow);
        gl_FragColor = vec4(col, glow * 0.72);
      }
    `,
  });
}

/**
 * Manages oncoming roadway cars & roadside puddle splash hazards:
 * - Headlight glow + road puddle light sweep warns the player in advance
 * - Passing the player launches water-spray droplets across the sidewalk
 * - Tilting the open umbrella down-right blocks the spray ("ナイスガード!")
 */
export class TrafficManager {
  public readonly group = new THREE.Group();

  private readonly cars: PassingCar[] = [];
  private spawnTimer = 5.5;

  private readonly headlightLight: THREE.PointLight;
  private readonly splashMesh: THREE.InstancedMesh;
  private readonly drops: SplashDrop[] = [];
  private dropCursor = 0;
  private readonly dummy = new THREE.Object3D();

  constructor() {
    // Dynamic warm-white headlight glow that sweeps across the sidewalk as a car approaches
    this.headlightLight = new THREE.PointLight(0xfff4d6, 0, 18, 1.8);
    this.headlightLight.position.set(GAME_CONFIG.traffic.roadLaneX - 0.8, 0.9, 0);
    this.group.add(this.headlightLight);

    // Lightweight instanced water spray droplets
    const dropGeo = new THREE.IcosahedronGeometry(0.065, 0);
    const dropMat = new THREE.MeshStandardMaterial({
      color: 0xbae6fd,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.82,
      roughness: 0.2,
    });
    this.splashMesh = new THREE.InstancedMesh(dropGeo, dropMat, MAX_SPLASH_DROPS);
    this.splashMesh.frustumCulled = false;

    for (let i = 0; i < MAX_SPLASH_DROPS; i++) {
      this.drops.push({
        active: false,
        age: 0,
        life: 0.55,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
      });
      this.hideDrop(i);
    }
    this.splashMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.splashMesh);
  }

  public reset(): void {
    for (const c of this.cars) {
      this.group.remove(c.mesh);
      disposeObject3D(c.mesh);
    }
    this.cars.length = 0;
    this.spawnTimer = 6.5;
    this.headlightLight.intensity = 0;

    for (let i = 0; i < this.drops.length; i++) {
      this.drops[i].active = false;
      this.hideDrop(i);
    }
    this.splashMesh.instanceMatrix.needsUpdate = true;
  }

  public dispose(): void {
    this.reset();
    this.splashMesh.geometry.dispose();
    (this.splashMesh.material as THREE.Material).dispose();
  }

  public step(
    player: PlayerUmbrella,
    dt: number,
    allowSpawn: boolean,
    intervalMultiplier = 1.0
  ): TrafficStepResult {
    const cfg = GAME_CONFIG.traffic;
    let warningActive = false;
    let warningUrgency = 0;
    let splashEvent: 'guard' | 'soaked' | null = null;
    let wetnessDelta = 0;
    const approachingCars: ApproachingCarCue[] = [];

    // 1. Spawn passing cars periodically
    if (allowSpawn) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnCar(player.z - cfg.spawnDistanceAhead);
        this.spawnTimer =
          THREE.MathUtils.lerp(cfg.intervalMin, cfg.intervalMax, Math.random()) *
          intervalMultiplier;
      }
    }

    // 2. Move cars & evaluate headlight warning / puddle splash
    let nearestWarningZ = -Infinity;
    let nearestDist = Infinity;

    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i];
      car.z += car.speed * dt;
      car.mesh.position.set(cfg.roadLaneX, 0, car.z);

      const distAhead = player.z - car.z; // Positive when car is ahead of player
      if (!car.splashed && distAhead > 0 && distAhead < 48) {
        const carProgress = THREE.MathUtils.clamp(
          1 - (distAhead - cfg.splashTriggerZWindow) / (48 - cfg.splashTriggerZWindow),
          0,
          1
        );
        approachingCars.push({
          progress: carProgress,
          urgent: carProgress >= 0.52,
        });
      }
      if (!car.splashed && distAhead > 0 && distAhead < cfg.warningLeadDistance) {
        warningActive = true;
        const urgency = 1 - distAhead / cfg.warningLeadDistance;
        if (urgency > warningUrgency) warningUrgency = urgency;
        if (distAhead < nearestDist) {
          nearestDist = distAhead;
          nearestWarningZ = car.z;
        }
      }

      // Trigger roadside splash as car passes beside the player
      if (!car.splashed && car.z >= player.z - cfg.splashTriggerZWindow) {
        car.splashed = true;
        this.emitSplashSpray(player.z);

        const isGuarding =
          player.tiltRad >= cfg.guardMinTiltRad &&
          player.heightOffset <= cfg.guardMaxHeightOffset &&
          player.shrinkAmount <= cfg.guardMaxShrink;

        if (isGuarding) {
          splashEvent = 'guard';
        } else {
          splashEvent = 'soaked';
          // Slightly gentler splash if player hugged the far-left wall
          const proximityFactor = THREE.MathUtils.clamp((player.x + 1.1) / 1.8, 0.55, 1.0);
          wetnessDelta = GAME_CONFIG.wetness.splashHitPenalty * proximityFactor;
        }
      }

      if (car.z > player.z + cfg.despawnDistanceBehind) {
        this.group.remove(car.mesh);
        disposeObject3D(car.mesh);
        this.cars.splice(i, 1);
      }
    }

    // Update approaching headlight sweep light
    if (warningActive) {
      this.headlightLight.position.set(cfg.roadLaneX - 1.1, 0.9, nearestWarningZ + 2.4);
      this.headlightLight.intensity = 4.5 + warningUrgency * 9.5;
    } else {
      this.headlightLight.intensity = THREE.MathUtils.lerp(
        this.headlightLight.intensity,
        0,
        1 - Math.exp(-8 * dt)
      );
    }

    this.updateSplashDrops(dt);

    return {
      warningActive,
      warningUrgency,
      splashEvent,
      wetnessDelta,
      approachingCars,
    };
  }

  private spawnCar(spawnZ: number): void {
    const mesh = this.createCarMesh();
    mesh.position.set(GAME_CONFIG.traffic.roadLaneX, 0, spawnZ);
    this.group.add(mesh);

    this.cars.push({
      mesh,
      z: spawnZ,
      speed: GAME_CONFIG.traffic.carSpeed + (Math.random() - 0.5) * 3.0,
      splashed: false,
    });
  }

  private createCarMesh(): THREE.Group {
    const group = new THREE.Group();
    const isTaxi = Math.random() < 0.35;
    const bodyColors = [0x1e293b, 0x334155, 0x475569, 0x0f172a, 0x7f1d1d];
    const bodyColor = isTaxi
      ? 0x0f172a
      : bodyColors[Math.floor(Math.random() * bodyColors.length)];

    const bodyMat = new THREE.MeshStandardMaterial({
      color: bodyColor,
      metalness: 0.52,
      roughness: 0.28,
    });
    const cabinMat = new THREE.MeshStandardMaterial({
      color: 0x0b1220,
      metalness: 0.78,
      roughness: 0.12,
    });
    const wheelMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.85,
    });

    // Lower body (car drives toward +Z, so front is +Z)
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.62, 4.35), bodyMat);
    body.position.y = 0.54;
    group.add(body);

    // Side taxi stripe if taxi
    if (isTaxi) {
      const stripeMat = new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0xca8a04,
        emissiveIntensity: 0.35,
        roughness: 0.35,
      });
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.91, 0.1, 4.1), stripeMat);
      stripe.position.y = 0.56;
      group.add(stripe);
    }

    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.54, 0.54, 2.05), cabinMat);
    cabin.position.set(0, 1.08, -0.18);
    group.add(cabin);

    // Glowing Japanese taxi roof lantern + red vacant indicator
    if (isTaxi) {
      const lantern = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.18, 0.22),
        new THREE.MeshStandardMaterial({
          color: 0xfef08a,
          emissive: 0xfacc15,
          emissiveIntensity: 2.2,
        })
      );
      lantern.position.set(0, 1.43, -0.05);
      group.add(lantern);

      const vacantSign = new THREE.Mesh(
        new THREE.BoxGeometry(0.22, 0.11, 0.04),
        new THREE.MeshStandardMaterial({
          color: 0xfca5a5,
          emissive: 0xef4444,
          emissiveIntensity: 2.2,
        })
      );
      vacantSign.position.set(-0.38, 0.96, 0.86);
      group.add(vacantSign);
    }

    // 4 wheels
    const wheelGeo = new THREE.CylinderGeometry(0.31, 0.31, 0.22, 10);
    wheelGeo.rotateZ(Math.PI / 2);
    for (const wx of [-0.92, 0.92]) {
      for (const wz of [-1.32, 1.32]) {
        const wheel = new THREE.Mesh(wheelGeo, wheelMat);
        wheel.position.set(wx, 0.31, wz);
        group.add(wheel);
      }
    }

    // Bright headlights + soft additive halos facing +Z (toward the player)
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xfff3c4,
      emissiveIntensity: 3.0,
    });
    const haloMat = createHeadlightHaloMaterial();
    for (const x of [-0.62, 0.62]) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16, 0.08), headMat);
      lamp.position.set(x, 0.58, 2.18);
      group.add(lamp);

      const halo = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.15), haloMat);
      halo.position.set(x, 0.58, 2.26);
      group.add(halo);
    }

    // Road-level headlight beam cone preview
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xfff3c4,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const beam = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 9.2), beamMat);
    beam.rotation.x = -Math.PI / 2;
    beam.position.set(0, 0.03, 6.6);
    group.add(beam);

    // Red tail lights facing -Z
    const tailMat = new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0xef4444,
      emissiveIntensity: 2.2,
    });
    for (const x of [-0.62, 0.62]) {
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.08), tailMat);
      tail.position.set(x, 0.62, -2.18);
      group.add(tail);
    }

    return group;
  }

  private emitSplashSpray(zCenter: number): void {
    const curbX = GAME_CONFIG.world.sidewalkWidth * 0.5 + 0.35;
    for (let i = 0; i < 32; i++) {
      const d = this.drops[this.dropCursor];
      this.dropCursor = (this.dropCursor + 1) % this.drops.length;

      d.active = true;
      d.age = 0;
      d.life = 0.45 + Math.random() * 0.3;
      d.pos.set(curbX, 0.12 + Math.random() * 0.2, zCenter + (Math.random() - 0.5) * 2.4);
      // Launch spray leftward onto the sidewalk
      d.vel.set(
        -(3.4 + Math.random() * 3.0),
        2.6 + Math.random() * 2.4,
        (Math.random() - 0.5) * 2.5
      );
    }
  }

  private updateSplashDrops(dt: number): void {
    let dirty = false;
    for (let i = 0; i < this.drops.length; i++) {
      const d = this.drops[i];
      if (!d.active) continue;
      dirty = true;

      d.age += dt;
      if (d.age >= d.life) {
        d.active = false;
        this.hideDrop(i);
        continue;
      }

      d.vel.y -= 9.8 * dt;
      d.pos.addScaledVector(d.vel, dt);
      const scale = Math.max(0.05, 1 - d.age / d.life) * 1.4;

      this.dummy.position.copy(d.pos);
      this.dummy.rotation.set(d.age * 5, d.age * 3, 0);
      this.dummy.scale.setScalar(scale);
      this.dummy.updateMatrix();
      this.splashMesh.setMatrixAt(i, this.dummy.matrix);
    }

    if (dirty) {
      this.splashMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private hideDrop(index: number): void {
    this.dummy.position.set(0, -50, 0);
    this.dummy.scale.setScalar(0.0001);
    this.dummy.updateMatrix();
    this.splashMesh.setMatrixAt(index, this.dummy.matrix);
  }
}
