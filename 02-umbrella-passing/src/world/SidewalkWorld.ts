import * as THREE from 'three';
import { GAME_CONFIG } from '../config';

/**
 * Phase 1 minimalist rainy-night sidewalk stage (300m corridor to the station):
 * - 2.4m wide sidewalk with left building/fence wall and right curb + roadway
 * - Instanced street lamps along the curb for clear speed & distance reference
 * - Simple station goal arch at z = -goalDistance
 */
export class SidewalkWorld {
  public readonly group = new THREE.Group();

  constructor() {
    const wCfg = GAME_CONFIG.world;
    const totalLen = wCfg.goalDistance + 80;
    const centerZ = -wCfg.goalDistance * 0.5 - 10;
    const halfSidewalk = wCfg.sidewalkWidth * 0.5;

    // 1. Sidewalk surface (x in [-1.2, +1.2])
    const sidewalkGeo = new THREE.PlaneGeometry(wCfg.sidewalkWidth, totalLen);
    sidewalkGeo.rotateX(-Math.PI / 2);
    const sidewalkMat = new THREE.MeshStandardMaterial({
      color: 0x2c3340,
      roughness: 0.42,
      metalness: 0.18,
    });
    const sidewalk = new THREE.Mesh(sidewalkGeo, sidewalkMat);
    sidewalk.position.set(0, 0, centerZ);
    sidewalk.receiveShadow = true;
    this.group.add(sidewalk);

    // Subtle tactile paving guide strip near the left-center of the sidewalk
    const stripGeo = new THREE.PlaneGeometry(0.28, totalLen);
    stripGeo.rotateX(-Math.PI / 2);
    const stripMat = new THREE.MeshStandardMaterial({
      color: 0x8a7d3b,
      roughness: 0.65,
    });
    const strip = new THREE.Mesh(stripGeo, stripMat);
    strip.position.set(-0.45, 0.004, centerZ);
    this.group.add(strip);

    // 2. Left wall / storefront boundary (x = -1.2)
    const wallGeo = new THREE.BoxGeometry(0.5, 3.6, totalLen);
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0x1e2533,
      roughness: 0.85,
    });
    const leftWall = new THREE.Mesh(wallGeo, wallMat);
    leftWall.position.set(-halfSidewalk - 0.25, 1.8, centerZ);
    leftWall.receiveShadow = true;
    this.group.add(leftWall);

    // 3. Right curb (x = +1.2)
    const curbGeo = new THREE.BoxGeometry(0.22, 0.16, totalLen);
    const curbMat = new THREE.MeshStandardMaterial({
      color: 0x525b6b,
      roughness: 0.7,
    });
    const curb = new THREE.Mesh(curbGeo, curbMat);
    curb.position.set(halfSidewalk + 0.11, 0.04, centerZ);
    this.group.add(curb);

    // 4. Roadway to the right (x > +1.32)
    const roadGeo = new THREE.PlaneGeometry(wCfg.roadWidth, totalLen);
    roadGeo.rotateX(-Math.PI / 2);
    const roadMat = new THREE.MeshStandardMaterial({
      color: 0x181c24,
      roughness: 0.28,
      metalness: 0.35,
    });
    const road = new THREE.Mesh(roadGeo, roadMat);
    road.position.set(halfSidewalk + 0.22 + wCfg.roadWidth * 0.5, -0.06, centerZ);
    this.group.add(road);

    // Roadway outer white line
    const lineGeo = new THREE.PlaneGeometry(0.14, totalLen);
    lineGeo.rotateX(-Math.PI / 2);
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xcbd5e1 });
    const roadLine = new THREE.Mesh(lineGeo, lineMat);
    roadLine.position.set(halfSidewalk + 0.48, -0.052, centerZ);
    this.group.add(roadLine);

    // 5. Instanced warm street lamps along the right curb
    const lampCount = Math.floor(totalLen / wCfg.lampInterval);
    const poleGeo = new THREE.CylinderGeometry(0.055, 0.075, 4.4, 6);
    const poleMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      metalness: 0.5,
      roughness: 0.5,
    });
    const headGeo = new THREE.BoxGeometry(0.55, 0.12, 0.22);
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xffe4b5,
      emissive: 0xffb347,
      emissiveIntensity: 2.2,
    });

    const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampCount);
    const heads = new THREE.InstancedMesh(headGeo, headMat, lampCount);
    const dummy = new THREE.Object3D();

    for (let i = 0; i < lampCount; i++) {
      const z = 12 - i * wCfg.lampInterval;
      dummy.position.set(halfSidewalk + 0.16, 2.2, z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      dummy.position.set(halfSidewalk - 0.12, 4.35, z);
      dummy.updateMatrix();
      heads.setMatrixAt(i, dummy.matrix);
    }
    poles.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    this.group.add(poles, heads);

    // 6. Simple Station Goal Arch at z = -goalDistance
    const goalGroup = new THREE.Group();
    goalGroup.position.set(0, 0, -wCfg.goalDistance);

    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.5 });
    const signMat = new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0x38bdf8,
      emissiveIntensity: 1.2,
    });

    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.24, 3.6, 0.24), pillarMat);
      pillar.position.set(side * (halfSidewalk + 0.05), 1.8, 0);
      goalGroup.add(pillar);
    }
    const header = new THREE.Mesh(
      new THREE.BoxGeometry(wCfg.sidewalkWidth + 0.4, 0.65, 0.35),
      signMat
    );
    header.position.set(0, 3.45, 0);
    goalGroup.add(header);
    this.group.add(goalGroup);
  }
}
