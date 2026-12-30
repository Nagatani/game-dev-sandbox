import * as THREE from 'three';
import { GAME_CONFIG } from '../config';
import { VehiclePhysics } from '../vehicle/VehiclePhysics';

interface SmokeParticle {
  active: boolean;
  age: number;
  life: number;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  baseScale: number;
  isDust: boolean;
}

interface SparkParticle {
  active: boolean;
  age: number;
  life: number;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
}

interface TrailRibbon {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  positions: Float32Array;
  history: THREE.Vector3[];
  activeCount: number;
}

const REAR_WHEEL_OFFSETS: [number, number, number][] = [
  [-1.08, 0.08, 1.35],
  [1.08, 0.08, 1.35],
];

const TAIL_LIGHT_OFFSETS: [number, number, number][] = [
  [-0.68, 0.68, 2.22],
  [0.68, 0.68, 2.22],
];

/**
 * Purely visual arcade driving effects driven by read-only VehiclePhysics state:
 * - Drift tire smoke (and off-road dust) via InstancedMesh
 * - Road skid marks ring buffer via InstancedMesh
 * - Turbo/high-speed & post-drift tail-light afterimage ribbons + spark particles
 */
export class VehicleEffects {
  public readonly group = new THREE.Group();

  private readonly smokeMesh: THREE.InstancedMesh;
  private readonly smokeParticles: SmokeParticle[] = [];
  private smokeCursor = 0;
  private smokeAccumulator = 0;

  private readonly sparkMesh: THREE.InstancedMesh;
  private readonly sparkParticles: SparkParticle[] = [];
  private sparkCursor = 0;
  private sparkAccumulator = 0;

  private readonly skidMesh: THREE.InstancedMesh;
  private skidCursor = 0;
  private readonly lastSkidPos = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly hasLastSkid = [false, false];

  private readonly trails: TrailRibbon[];
  private trailSampleTimer = 0;

  private wasDrifting = false;
  private postDriftTurboTimer = 0;

  private readonly dummy = new THREE.Object3D();
  private readonly forwardVec = new THREE.Vector3();
  private readonly rightVec = new THREE.Vector3();
  private readonly tempPos = new THREE.Vector3();
  private readonly tempColor = new THREE.Color();

  constructor() {
    const cfg = GAME_CONFIG.effects;

    // 1. Tire Smoke (InstancedMesh)
    const smokeGeo = new THREE.IcosahedronGeometry(0.42, 0);
    const smokeMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.95,
      metalness: 0.0,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    this.smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, cfg.maxSmokeParticles);
    this.smokeMesh.frustumCulled = false;
    for (let i = 0; i < cfg.maxSmokeParticles; i++) {
      this.smokeParticles.push({
        active: false,
        age: 0,
        life: 0.6,
        position: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        baseScale: 1,
        isDust: false,
      });
      this.hideInstance(this.smokeMesh, i);
    }
    this.smokeMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.smokeMesh);

    // 2. Sparks (InstancedMesh with high emissive intensity for bloom)
    const sparkGeo = new THREE.BoxGeometry(0.08, 0.08, 0.52);
    const sparkMat = new THREE.MeshBasicMaterial({
      color: 0xffc857,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkMesh = new THREE.InstancedMesh(sparkGeo, sparkMat, cfg.maxSparkParticles);
    this.sparkMesh.frustumCulled = false;
    for (let i = 0; i < cfg.maxSparkParticles; i++) {
      this.sparkParticles.push({
        active: false,
        age: 0,
        life: 0.35,
        position: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
      });
      this.hideInstance(this.sparkMesh, i);
    }
    this.sparkMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.sparkMesh);

    // 3. Skid Marks on road surface (InstancedMesh ring buffer)
    const skidGeo = new THREE.PlaneGeometry(0.36, 1.0);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0x0b0d12,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });
    this.skidMesh = new THREE.InstancedMesh(skidGeo, skidMat, cfg.maxSkidMarks);
    this.skidMesh.frustumCulled = false;
    for (let i = 0; i < cfg.maxSkidMarks; i++) {
      this.hideInstance(this.skidMesh, i);
    }
    this.skidMesh.instanceMatrix.needsUpdate = true;
    this.group.add(this.skidMesh);

    // 4. Tail-light afterimage trails (left & right additive ribbons)
    this.trails = [
      this.createTrailRibbon(cfg.tailTrailSegments),
      this.createTrailRibbon(cfg.tailTrailSegments),
    ];
    for (const trail of this.trails) {
      this.group.add(trail.mesh);
    }
  }

  public resetTrails(): void {
    this.hasLastSkid[0] = false;
    this.hasLastSkid[1] = false;
    this.postDriftTurboTimer = 0;
    for (const trail of this.trails) {
      trail.activeCount = 0;
      trail.mesh.visible = false;
    }
  }

  public update(vehicle: VehiclePhysics, dt: number): void {
    const cfg = GAME_CONFIG.effects;
    vehicle.getForwardVector(this.forwardVec);
    vehicle.getRightVector(this.rightVec);

    // Track drift-exit transition to trigger visual post-drift turbo burst
    if (this.wasDrifting && !vehicle.isDrifting && vehicle.forwardSpeed > 18) {
      this.postDriftTurboTimer = cfg.postDriftBoostVisualSeconds;
    }
    this.wasDrifting = vehicle.isDrifting;

    if (this.postDriftTurboTimer > 0) {
      this.postDriftTurboTimer = Math.max(0, this.postDriftTurboTimer - dt);
    }

    const isTurboVisualActive =
      vehicle.isBoosting ||
      this.postDriftTurboTimer > 0 ||
      (vehicle.forwardSpeed >= cfg.turboVisualMinSpeed && vehicle.longitudinalAccel > -2);

    this.updateSmoke(vehicle, dt);
    this.updateSkidMarks(vehicle);
    this.updateSparks(vehicle, dt, isTurboVisualActive);
    this.updateTailTrails(vehicle, dt, isTurboVisualActive);
  }

  public dispose(): void {
    this.smokeMesh.geometry.dispose();
    (this.smokeMesh.material as THREE.Material).dispose();
    this.sparkMesh.geometry.dispose();
    (this.sparkMesh.material as THREE.Material).dispose();
    this.skidMesh.geometry.dispose();
    (this.skidMesh.material as THREE.Material).dispose();
    for (const trail of this.trails) {
      trail.geometry.dispose();
      (trail.mesh.material as THREE.Material).dispose();
    }
  }

  private createTrailRibbon(segments: number): TrailRibbon {
    const vertexCount = segments * 2;
    const positions = new Float32Array(vertexCount * 3);
    const colors = new Float32Array(vertexCount * 3);
    const indices: number[] = [];

    for (let i = 0; i < segments; i++) {
      const fade = 1 - i / (segments - 1);
      const intensity = fade * fade;
      // Warm glowing red-orange tail afterimage (high values trigger subtle bloom)
      for (let v = 0; v < 2; v++) {
        const idx = (i * 2 + v) * 3;
        colors[idx] = 2.4 * intensity;
        colors[idx + 1] = 0.25 * intensity;
        colors[idx + 2] = 0.12 * intensity;
      }
      if (i < segments - 1) {
        const base = i * 2;
        indices.push(base, base + 1, base + 2);
        indices.push(base + 1, base + 3, base + 2);
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setIndex(indices);

    const material = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.visible = false;

    const history: THREE.Vector3[] = [];
    for (let i = 0; i < segments; i++) {
      history.push(new THREE.Vector3());
    }

    return { mesh, geometry, positions, history, activeCount: 0 };
  }

  private localToWorld(
    vehicle: VehiclePhysics,
    lx: number,
    ly: number,
    lz: number,
    target: THREE.Vector3
  ): THREE.Vector3 {
    // Vehicle forward is -Z, so +lz moves backward along -forwardVec
    return target
      .copy(vehicle.position)
      .addScaledVector(this.rightVec, lx)
      .addScaledVector(this.forwardVec, -lz)
      .setY(vehicle.position.y + ly);
  }

  private updateSmoke(vehicle: VehiclePhysics, dt: number): void {
    const emitDriftSmoke =
      vehicle.isDrifting || (Math.abs(vehicle.lateralSpeed) > 6.5 && vehicle.forwardSpeed > 12);
    const emitOffRoadDust = vehicle.isOffRoad && Math.abs(vehicle.forwardSpeed) > 8;

    if (emitDriftSmoke || emitOffRoadDust) {
      this.smokeAccumulator += dt * (emitDriftSmoke ? 42 : 20);
      while (this.smokeAccumulator >= 1) {
        this.smokeAccumulator -= 1;
        for (const [lx, ly, lz] of REAR_WHEEL_OFFSETS) {
          this.spawnSmoke(vehicle, lx, ly + 0.15, lz, emitOffRoadDust && !emitDriftSmoke);
        }
      }
    } else {
      this.smokeAccumulator = 0;
    }

    let dirty = false;
    for (let i = 0; i < this.smokeParticles.length; i++) {
      const p = this.smokeParticles[i];
      if (!p.active) continue;
      dirty = true;

      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        this.hideInstance(this.smokeMesh, i);
        continue;
      }

      p.position.addScaledVector(p.velocity, dt);
      p.velocity.multiplyScalar(Math.exp(-2.8 * dt));
      p.velocity.y += 1.4 * dt;

      const t = p.age / p.life;
      const scale = p.baseScale * (0.45 + t * 2.1) * (1 - t * 0.65);

      this.dummy.position.copy(p.position);
      this.dummy.rotation.set(t * 2, t * 3, 0);
      this.dummy.scale.setScalar(Math.max(0.01, scale));
      this.dummy.updateMatrix();
      this.smokeMesh.setMatrixAt(i, this.dummy.matrix);

      if (p.isDust) {
        this.tempColor.setHex(0xe8c391);
      } else {
        this.tempColor.setHex(0xf8fafc);
      }
      this.smokeMesh.setColorAt(i, this.tempColor);
    }

    if (dirty) {
      this.smokeMesh.instanceMatrix.needsUpdate = true;
      if (this.smokeMesh.instanceColor) {
        this.smokeMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  private spawnSmoke(
    vehicle: VehiclePhysics,
    lx: number,
    ly: number,
    lz: number,
    isDust: boolean
  ): void {
    const p = this.smokeParticles[this.smokeCursor];
    this.smokeCursor = (this.smokeCursor + 1) % this.smokeParticles.length;

    p.active = true;
    p.age = 0;
    p.life = 0.42 + Math.random() * 0.28;
    p.baseScale = 0.65 + Math.random() * 0.45;
    p.isDust = isDust;

    this.localToWorld(vehicle, lx, ly, lz, p.position);
    p.position.x += (Math.random() - 0.5) * 0.35;
    p.position.z += (Math.random() - 0.5) * 0.35;

    p.velocity
      .copy(vehicle.velocity)
      .multiplyScalar(0.18)
      .addScaledVector(this.rightVec, (Math.random() - 0.5) * 2.2);
    p.velocity.y = 0.8 + Math.random() * 1.0;
  }

  private updateSkidMarks(vehicle: VehiclePhysics): void {
    const leaveSkids =
      !vehicle.isOffRoad &&
      (vehicle.isDrifting ||
        (vehicle.isBraking && vehicle.forwardSpeed > 14) ||
        Math.abs(vehicle.lateralSpeed) > 7.5);

    if (!leaveSkids) {
      this.hasLastSkid[0] = false;
      this.hasLastSkid[1] = false;
      return;
    }

    let placed = false;
    for (let w = 0; w < 2; w++) {
      const [lx, , lz] = REAR_WHEEL_OFFSETS[w];
      this.localToWorld(vehicle, lx, 0.068, lz, this.tempPos);

      if (!this.hasLastSkid[w]) {
        this.lastSkidPos[w].copy(this.tempPos);
        this.hasLastSkid[w] = true;
        continue;
      }

      const dx = this.tempPos.x - this.lastSkidPos[w].x;
      const dz = this.tempPos.z - this.lastSkidPos[w].z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.75) continue;

      if (dist < 6.0) {
        const midX = (this.lastSkidPos[w].x + this.tempPos.x) * 0.5;
        const midY = (this.lastSkidPos[w].y + this.tempPos.y) * 0.5;
        const midZ = (this.lastSkidPos[w].z + this.tempPos.z) * 0.5;
        const yaw = Math.atan2(dx, dz);

        this.dummy.position.set(midX, midY, midZ);
        this.dummy.rotation.set(0, yaw, 0);
        this.dummy.scale.set(1, 1, dist + 0.12);
        this.dummy.updateMatrix();
        this.skidMesh.setMatrixAt(this.skidCursor, this.dummy.matrix);
        this.skidCursor = (this.skidCursor + 1) % GAME_CONFIG.effects.maxSkidMarks;
        placed = true;
      }

      this.lastSkidPos[w].copy(this.tempPos);
    }

    if (placed) {
      this.skidMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private updateSparks(
    vehicle: VehiclePhysics,
    dt: number,
    isTurboVisualActive: boolean
  ): void {
    const emitSparks =
      isTurboVisualActive ||
      vehicle.isDriftCharged ||
      (vehicle.isDrifting && Math.abs(vehicle.lateralSpeed) > 5.5);

    if (emitSparks) {
      const rate = isTurboVisualActive ? 65 : vehicle.isDriftCharged ? 48 : 24;
      this.sparkAccumulator += dt * rate;
      while (this.sparkAccumulator >= 1) {
        this.sparkAccumulator -= 1;
        this.spawnSpark(vehicle, isTurboVisualActive);
      }
    } else {
      this.sparkAccumulator = 0;
    }

    let dirty = false;
    for (let i = 0; i < this.sparkParticles.length; i++) {
      const p = this.sparkParticles[i];
      if (!p.active) continue;
      dirty = true;

      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        this.hideInstance(this.sparkMesh, i);
        continue;
      }

      p.velocity.y -= 18 * dt;
      p.position.addScaledVector(p.velocity, dt);
      if (p.position.y < 0.08) {
        p.position.y = 0.08;
        p.velocity.y *= -0.35;
      }

      const lifeRatio = 1 - p.age / p.life;
      const yaw = Math.atan2(p.velocity.x, p.velocity.z);
      this.dummy.position.copy(p.position);
      this.dummy.rotation.set(0, yaw, 0);
      this.dummy.scale.set(lifeRatio, lifeRatio, 0.5 + lifeRatio * 1.1);
      this.dummy.updateMatrix();
      this.sparkMesh.setMatrixAt(i, this.dummy.matrix);
    }

    if (dirty) {
      this.sparkMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private spawnSpark(vehicle: VehiclePhysics, isTurbo: boolean): void {
    const p = this.sparkParticles[this.sparkCursor];
    this.sparkCursor = (this.sparkCursor + 1) % this.sparkParticles.length;

    p.active = true;
    p.age = 0;
    p.life = 0.18 + Math.random() * 0.2;

    const side = Math.random() > 0.5 ? 1 : -1;
    const lx = isTurbo ? side * (0.45 + Math.random() * 0.35) : side * 1.05;
    this.localToWorld(vehicle, lx, 0.22, 1.95, p.position);

    const ejectSpeed = isTurbo ? 14 + Math.random() * 8 : 6 + Math.random() * 5;
    p.velocity
      .copy(vehicle.velocity)
      .multiplyScalar(0.35)
      .addScaledVector(this.forwardVec, -ejectSpeed)
      .addScaledVector(this.rightVec, (Math.random() - 0.5) * 6.5);
    p.velocity.y = 1.6 + Math.random() * 3.0;
  }

  private updateTailTrails(
    vehicle: VehiclePhysics,
    dt: number,
    isTurboVisualActive: boolean
  ): void {
    const segments = GAME_CONFIG.effects.tailTrailSegments;
    this.trailSampleTimer += dt;
    const shouldSample = this.trailSampleTimer >= 0.016;
    if (shouldSample) {
      this.trailSampleTimer = 0;
    }

    const showTrail = isTurboVisualActive || vehicle.isDrifting;

    for (let i = 0; i < 2; i++) {
      const trail = this.trails[i];
      const [lx, ly, lz] = TAIL_LIGHT_OFFSETS[i];

      if (showTrail) {
        this.localToWorld(vehicle, lx, ly, lz, this.tempPos);

        if (shouldSample || trail.activeCount === 0) {
          for (let s = segments - 1; s > 0; s--) {
            trail.history[s].copy(trail.history[s - 1]);
          }
          trail.history[0].copy(this.tempPos);
          trail.activeCount = Math.min(trail.activeCount + 1, segments);
        } else {
          trail.history[0].copy(this.tempPos);
        }
      } else if (trail.activeCount > 0 && shouldSample) {
        trail.activeCount = Math.max(0, trail.activeCount - 2);
      }

      if (trail.activeCount < 2) {
        trail.mesh.visible = false;
        continue;
      }

      trail.mesh.visible = true;
      const halfHeight = isTurboVisualActive ? 0.13 : 0.08;

      for (let s = 0; s < segments; s++) {
        const clamped = Math.min(s, trail.activeCount - 1);
        const pt = trail.history[clamped];
        const taper = 1 - s / segments;
        const h = halfHeight * taper;

        const base = s * 6;
        trail.positions[base] = pt.x;
        trail.positions[base + 1] = pt.y + h;
        trail.positions[base + 2] = pt.z;

        trail.positions[base + 3] = pt.x;
        trail.positions[base + 4] = pt.y - h;
        trail.positions[base + 5] = pt.z;
      }

      const posAttr = trail.geometry.getAttribute('position') as THREE.BufferAttribute;
      posAttr.needsUpdate = true;
    }
  }

  private hideInstance(mesh: THREE.InstancedMesh, index: number): void {
    this.dummy.position.set(0, -100, 0);
    this.dummy.rotation.set(0, 0, 0);
    this.dummy.scale.setScalar(0.0001);
    this.dummy.updateMatrix();
    mesh.setMatrixAt(index, this.dummy.matrix);
  }
}
