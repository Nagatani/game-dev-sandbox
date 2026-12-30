import * as THREE from 'three';
import { GAME_CONFIG } from '../config';

export interface VehicleRig {
  root: THREE.Group;
  chassis: THREE.Group;
  frontWheelPivots: THREE.Group[];
  wheels: THREE.Object3D[];
  brakeLightMaterial: THREE.MeshStandardMaterial;
}

export interface VehicleVisualOptions {
  bodyColor?: number;
  accentColor?: number;
}

/**
 * Factory layer for 3D assets.
 * Phase 1 uses lightweight procedural geometry; later this can swap in GLTFLoader (.glb)
 * while keeping the exact same VehicleRig contract for VehicleVisual.
 */
export function createVehicleRig(options: VehicleVisualOptions = {}): VehicleRig {
  const bodyColor = options.bodyColor ?? 0xe11d48;
  const accentColor = options.accentColor ?? 0xf8fafc;
  const wheelRadius = GAME_CONFIG.vehicle.wheelRadius;

  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);

  const bodyMat = new THREE.MeshStandardMaterial({
    color: bodyColor,
    metalness: 0.35,
    roughness: 0.35,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    metalness: 0.2,
    roughness: 0.4,
  });
  const cabinMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    metalness: 0.65,
    roughness: 0.15,
  });
  const darkTrimMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.75,
  });

  // Lower body
  const mainBody = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.56, 4.35), bodyMat);
  mainBody.position.set(0, 0.58, 0);
  mainBody.castShadow = true;
  mainBody.receiveShadow = true;
  chassis.add(mainBody);

  // Sloped nose hood (facing -Z as forward)
  const nose = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.36, 1.35), bodyMat);
  nose.position.set(0, 0.54, -2.05);
  nose.rotation.x = 0.12;
  nose.castShadow = true;
  chassis.add(nose);

  // Racing stripe
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.03, 4.25), accentMat);
  stripe.position.set(0, 0.875, -0.05);
  chassis.add(stripe);

  // Cabin canopy
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.52, 1.85), cabinMat);
  cabin.position.set(0, 1.1, 0.15);
  cabin.castShadow = true;
  chassis.add(cabin);

  // Rear wing
  const wingBlade = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.1, 0.45), darkTrimMat);
  wingBlade.position.set(0, 1.24, 1.92);
  wingBlade.rotation.x = 0.12;
  wingBlade.castShadow = true;
  chassis.add(wingBlade);

  for (const x of [-0.68, 0.68]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.42, 0.24), darkTrimMat);
    strut.position.set(x, 1.0, 1.9);
    chassis.add(strut);
  }

  // Headlights (-Z)
  const headLightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfff3c4,
    emissiveIntensity: 0.9,
  });
  for (const x of [-0.68, 0.68]) {
    const light = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16, 0.08), headLightMat);
    light.position.set(x, 0.62, -2.68);
    chassis.add(light);
  }

  // Brake lights (+Z)
  const brakeLightMaterial = new THREE.MeshStandardMaterial({
    color: 0x7f1d1d,
    emissive: 0xef4444,
    emissiveIntensity: 0.25,
  });
  for (const x of [-0.68, 0.68]) {
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.18, 0.08), brakeLightMaterial);
    tail.position.set(x, 0.68, 2.18);
    chassis.add(tail);
  }

  // Wheels
  const wheelGeo = new THREE.CylinderGeometry(wheelRadius, wheelRadius, 0.34, 18);
  wheelGeo.rotateZ(Math.PI / 2);
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 });
  const rimGeo = new THREE.CylinderGeometry(wheelRadius * 0.56, wheelRadius * 0.56, 0.36, 12);
  rimGeo.rotateZ(Math.PI / 2);
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xe2e8f0,
    metalness: 0.6,
    roughness: 0.3,
  });

  const makeWheelMesh = (): THREE.Group => {
    const wheelGroup = new THREE.Group();
    const tire = new THREE.Mesh(wheelGeo, tireMat);
    tire.castShadow = true;
    const rim = new THREE.Mesh(rimGeo, rimMat);
    wheelGroup.add(tire, rim);
    return wheelGroup;
  };

  const frontWheelPivots: THREE.Group[] = [];
  const wheels: THREE.Object3D[] = [];

  const frontPositions: [number, number, number][] = [
    [-1.08, wheelRadius, -1.35],
    [1.08, wheelRadius, -1.35],
  ];
  for (const [x, y, z] of frontPositions) {
    const pivot = new THREE.Group();
    pivot.position.set(x, y, z);
    const wheel = makeWheelMesh();
    pivot.add(wheel);
    root.add(pivot);
    frontWheelPivots.push(pivot);
    wheels.push(wheel);
  }

  const rearPositions: [number, number, number][] = [
    [-1.1, wheelRadius, 1.35],
    [1.1, wheelRadius, 1.35],
  ];
  for (const [x, y, z] of rearPositions) {
    const wheel = makeWheelMesh();
    wheel.position.set(x, y, z);
    root.add(wheel);
    wheels.push(wheel);
  }

  return {
    root,
    chassis,
    frontWheelPivots,
    wheels,
    brakeLightMaterial,
  };
}
